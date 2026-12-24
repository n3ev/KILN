import { rowsOf, type Database } from "@kiln/db";
import { sql } from "drizzle-orm";
import { PauseReason, pauseRuns, requeueStoppedRuns, resumeRuns } from "./run-control.js";

const DAY_MS = 24 * 60 * 60 * 1_000;
export const GRACE_DAYS = 7;
export const RETENTION_NOTICE_DAYS = 30;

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
  await pauseRuns(tx, accountId, PauseReason.payment);
  await audit(tx, accountId, "billing.paused");
}

/** Undoes grace or a billing pause. An operator's suspension is not billing's to lift. */
export async function restoreAfterPayment(tx: Database, accountId: string): Promise<void> {
  const before = rowsOf<{ status: string; billing_paused_at: unknown }>(await tx.execute(sql`
    SELECT status, billing_paused_at FROM accounts WHERE id = ${accountId} FOR NO KEY UPDATE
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
  await resumeRuns(tx, accountId, PauseReason.payment);
  await audit(tx, accountId, "billing.restored");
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
    FOR NO KEY UPDATE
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
