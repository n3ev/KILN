import { RunEvent } from "@kiln/contracts";
import { rowsOf, type Database } from "@kiln/db";
import { PostgresJobQueue } from "@kiln/jobs";
import { sql } from "drizzle-orm";

const DAY_MS = 24 * 60 * 60 * 1_000;
export const GRACE_DAYS = 7;
export const RETENTION_NOTICE_DAYS = 30;

/** Recovery finds the runs billing paused by this reason, so a customer's own pause survives it. */
export const BILLING_PAUSE_REASON = "Payment is overdue";

export type AccountStanding =
  | { readonly state: "good" }
  | { readonly state: "grace"; readonly pausesAt: string }
  | { readonly state: "paused"; readonly since: string; readonly retentionNotice: boolean; readonly subscribed: boolean };

export interface StandingRow {
  readonly status: string;
  readonly plan_id: string | null;
  readonly payment_failed_at: Date | string | null;
  readonly billing_paused_at: Date | string | null;
  readonly retention_notice_at: Date | string | null;
}

export function accountStanding(row: StandingRow): AccountStanding {
  if (row.billing_paused_at) {
    return {
      state: "paused",
      since: new Date(row.billing_paused_at).toISOString(),
      retentionNotice: row.retention_notice_at !== null,
      subscribed: row.plan_id !== null,
    };
  }
  if (row.status === "past_due" && row.payment_failed_at) {
    return {
      state: "grace",
      pausesAt: new Date(new Date(row.payment_failed_at).getTime() + GRACE_DAYS * DAY_MS).toISOString(),
    };
  }
  return { state: "good" };
}

async function audit(tx: Database, accountId: string, action: string): Promise<void> {
  await tx.execute(sql`
    INSERT INTO audit_log (account_id, actor, action, subject_type, subject_id, metadata)
    VALUES (${accountId}, 'system', ${action}, 'account', ${accountId}, '{}'::jsonb)
  `);
}

/**
 * Starts the grace clock at the failure itself, not at delivery. Stripe retries
 * a card several times, so the earliest failure wins and a retry never extends
 * the grace period.
 */
export async function beginGrace(tx: Database, accountId: string, failedAt: Date): Promise<void> {
  await tx.execute(sql`
    UPDATE accounts SET
      status = CASE WHEN status IN ('trialing', 'active') THEN 'past_due'::account_status ELSE status END,
      payment_failed_at = LEAST(payment_failed_at, ${failedAt.toISOString()}::timestamptz)
    WHERE id = ${accountId}
  `);
}

/** Stops agents and freezes ventures. Nothing is deleted, and mirrors keep syncing. */
export async function pauseForBilling(tx: Database, accountId: string, now: Date): Promise<void> {
  const at = now.toISOString();
  const paused = rowsOf<{ id: string }>(await tx.execute(sql`
    UPDATE accounts SET status = 'suspended', billing_paused_at = ${at}
    WHERE id = ${accountId} AND billing_paused_at IS NULL AND status NOT IN ('suspended', 'closed')
    RETURNING id
  `));
  if (paused.length === 0) return;
  await tx.execute(sql`
    UPDATE ventures SET billing_paused_from = status, status = 'paused'
    WHERE account_id = ${accountId} AND status IN ('building', 'live')
  `);
  // Queued and checkpoint-blocked runs have no agent working. The executor
  // refuses to start them while the account is suspended.
  const event = RunEvent.parse({ type: "run.paused", reason: BILLING_PAUSE_REASON });
  await tx.execute(sql`
    WITH stopped AS (
      UPDATE runs SET status = 'paused' FROM ventures
      WHERE ventures.id = runs.venture_id AND ventures.account_id = ${accountId} AND runs.status = 'running'
      RETURNING runs.id
    )
    INSERT INTO run_events (run_id, type, payload, actor)
    SELECT id, ${event.type}, ${JSON.stringify(event)}::jsonb, 'system' FROM stopped
  `);
  await audit(tx, accountId, "billing.paused");
}

/** Undoes grace or a billing pause. An operator's suspension is not billing's to lift. */
export async function restoreAfterPayment(tx: Database, accountId: string): Promise<void> {
  const before = rowsOf<{ status: string; billing_paused_at: unknown }>(await tx.execute(sql`
    SELECT status, billing_paused_at FROM accounts WHERE id = ${accountId} FOR UPDATE
  `))[0];
  if (!before || before.status === "closed") return;
  if (before.status === "suspended" && !before.billing_paused_at) return;
  await tx.execute(sql`
    UPDATE accounts SET status = 'active', payment_failed_at = NULL, billing_paused_at = NULL,
      retention_notice_at = NULL
    WHERE id = ${accountId}
  `);
  if (!before.billing_paused_at) return;

  await tx.execute(sql`
    UPDATE ventures SET status = billing_paused_from, billing_paused_from = NULL
    WHERE account_id = ${accountId} AND status = 'paused' AND billing_paused_from IS NOT NULL
  `);
  const event = RunEvent.parse({ type: "run.resumed" });
  await tx.execute(sql`
    WITH resumed AS (
      UPDATE runs SET status = 'running' FROM ventures
      WHERE ventures.id = runs.venture_id AND ventures.account_id = ${accountId} AND runs.status = 'paused'
        AND (
          SELECT payload ->> 'reason' FROM run_events
          WHERE run_id = runs.id AND type = 'run.paused' ORDER BY seq DESC LIMIT 1
        ) = ${BILLING_PAUSE_REASON}
      RETURNING runs.id
    )
    INSERT INTO run_events (run_id, type, payload, actor)
    SELECT id, ${event.type}, ${JSON.stringify(event)}::jsonb, 'system' FROM resumed
  `);
  await requeueStoppedRuns(tx, accountId);
  await audit(tx, accountId, "billing.restored");
}

/**
 * Queues runs that a billing pause left without a worker. A run whose worker
 * has not yet reached a phase boundary still has a job; that job either carries
 * on or stops, and the hourly sweep catches the second case.
 */
async function requeueStoppedRuns(tx: Database, accountId?: string): Promise<void> {
  const runs = rowsOf<{ id: string }>(await tx.execute(sql`
    SELECT runs.id FROM runs
    JOIN ventures ON ventures.id = runs.venture_id
    JOIN accounts ON accounts.id = ventures.account_id
    WHERE accounts.status = 'active'
      AND (${accountId ?? null}::uuid IS NULL OR accounts.id = ${accountId ?? null}::uuid)
      AND (
        (runs.status = 'running' AND (
          SELECT type FROM run_events
          WHERE run_id = runs.id AND type IN ('run.started', 'run.paused', 'run.resumed')
          ORDER BY seq DESC LIMIT 1
        ) = 'run.resumed')
        OR (runs.status = 'queued' AND ${accountId ?? null}::uuid IS NOT NULL)
      )
      AND NOT EXISTS (
        SELECT 1 FROM job_queue
        WHERE name = 'run.execute' AND status IN ('pending', 'running') AND payload ->> 'runId' = runs.id::text
      )
  `));
  // The queue shares this transaction, so a resumed run always has its job.
  const queue = new PostgresJobQueue({ database: tx });
  for (const run of runs) {
    await queue.enqueue("run.execute", { runId: run.id, autoApproveSandboxCheckpoints: false });
  }
}

export interface DunningSweep {
  readonly paused: number;
  readonly noticed: number;
}

/** The time-based half of dunning. Safe to run at any frequency. */
export async function sweepDunning(tx: Database, now = new Date()): Promise<DunningSweep> {
  const before = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
  const overdue = rowsOf<{ id: string }>(await tx.execute(sql`
    SELECT id FROM accounts
    WHERE status = 'past_due' AND payment_failed_at <= ${before(GRACE_DAYS)}
    FOR UPDATE
  `));
  for (const account of overdue) await pauseForBilling(tx, account.id, now);

  const noticed = rowsOf<{ id: string }>(await tx.execute(sql`
    UPDATE accounts SET retention_notice_at = ${now.toISOString()}
    WHERE status = 'suspended' AND billing_paused_at <= ${before(RETENTION_NOTICE_DAYS)}
      AND retention_notice_at IS NULL
    RETURNING id
  `));
  for (const account of noticed) await audit(tx, account.id, "billing.retention_notice");

  await requeueStoppedRuns(tx);
  return { paused: overdue.length, noticed: noticed.length };
}
