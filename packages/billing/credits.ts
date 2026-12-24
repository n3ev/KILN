import { migrateEntitlements } from "@kiln/contracts";
import { rowsOf, type Database } from "@kiln/db";
import { sql } from "drizzle-orm";
import { weeklyCreditMicros } from "./entitlements.js";
import { PauseReason, resumeRuns } from "./run-control.js";

const WEEK_MS = 7 * 24 * 60 * 60 * 1_000;
/** The hourly job's start wobbles; without slack a grant could slip an hour each week. */
const SLACK_MS = 5 * 60 * 1_000;
const MICROS_PER_CREDIT = 1_000;
const LOW_SHARE = 0.2;

export interface CreditSummary {
  readonly balance: number;
  readonly weekly: number;
  /** `low` once 80% of a week's credits are used; `out` once a build has had to stop. */
  readonly state: "ok" | "low" | "out";
}

export async function creditSummary(tx: Database, accountId: string): Promise<CreditSummary> {
  const row = rowsOf<{ balance: string | number; entitlements: unknown; stopped: boolean }>(await tx.execute(sql`
    SELECT plans.entitlements,
      COALESCE((SELECT sum(delta_micros) FROM credit_ledger WHERE account_id = accounts.id), 0) AS balance,
      EXISTS (
        SELECT 1 FROM runs JOIN ventures ON ventures.id = runs.venture_id
        WHERE ventures.account_id = accounts.id AND runs.status = 'paused' AND (
          SELECT payload ->> 'reason' FROM run_events
          WHERE run_id = runs.id AND type = 'run.paused' ORDER BY seq DESC LIMIT 1
        ) = ${PauseReason.credits}
      ) AS stopped
    FROM accounts LEFT JOIN plans ON plans.id = accounts.plan_id
    WHERE accounts.id = ${accountId}
  `))[0];
  const balance = Math.floor(Number(row?.balance ?? 0) / MICROS_PER_CREDIT);
  if (!row?.entitlements) return { balance, weekly: 0, state: "ok" };
  const weekly = migrateEntitlements(row.entitlements)["credits.weekly"];
  const state = row.stopped || balance <= 0 ? "out" : balance <= weekly * LOW_SHARE ? "low" : "ok";
  return { balance, weekly, state };
}

/**
 * Brings the last seven days' plan grants up to the plan's weekly allowance.
 *
 * Granting the shortfall covers every case with one rule: a new week grants
 * the full amount, an upgrade grants the difference at once, and a repeat or a
 * downgrade grants nothing. It runs weekly even for annual billing, so a
 * refunded year has not already handed over a year of credits.
 */
export async function grantWeeklyCredits(tx: Database, accountId: string, now = new Date()): Promise<void> {
  const account = rowsOf<{ entitlements: unknown }>(await tx.execute(sql`
    SELECT plans.entitlements FROM accounts JOIN plans ON plans.id = accounts.plan_id
    WHERE accounts.id = ${accountId} AND accounts.status = 'active'
    FOR NO KEY UPDATE OF accounts
  `))[0];
  if (!account) return;
  const since = new Date(now.getTime() - WEEK_MS + SLACK_MS).toISOString();
  const recent = rowsOf<{ micros: string | number }>(await tx.execute(sql`
    SELECT COALESCE(sum(delta_micros), 0) AS micros FROM credit_ledger
    WHERE account_id = ${accountId} AND kind = 'grant' AND metadata ->> 'source' = 'plan' AND created_at > ${since}
  `))[0];
  const due = weeklyCreditMicros(account) - Number(recent?.micros ?? 0);
  if (due <= 0) return;
  await addCredits(tx, accountId, due, "Weekly plan credits", { source: "plan" }, now);
}

export async function addCredits(
  tx: Database,
  accountId: string,
  micros: number,
  reason: string,
  metadata: Record<string, string>,
  now = new Date(),
): Promise<void> {
  if (!Number.isSafeInteger(micros) || micros <= 0) throw new Error(`Invalid credit grant: ${micros}`);
  await tx.execute(sql`
    INSERT INTO credit_ledger (account_id, delta_micros, kind, reason, metadata, created_at)
    VALUES (${accountId}, ${micros}, 'grant', ${reason}, ${JSON.stringify(metadata)}::jsonb, ${now.toISOString()})
  `);
  await resumeRuns(tx, accountId, PauseReason.credits);
}

/** The weekly half of credits, called by the hourly job. */
export async function sweepCredits(tx: Database, now = new Date()): Promise<void> {
  const accounts = rowsOf<{ id: string }>(await tx.execute(sql`
    SELECT id FROM accounts WHERE status = 'active' AND plan_id IS NOT NULL
  `));
  for (const account of accounts) await grantWeeklyCredits(tx, account.id, now);

  // A top-up can land in the moment between a run finding no credits and
  // recording that it stopped, which leaves nothing for the grant to resume.
  const missed = rowsOf<{ account_id: string }>(await tx.execute(sql`
    SELECT DISTINCT ventures.account_id FROM runs
    JOIN ventures ON ventures.id = runs.venture_id
    JOIN LATERAL (
      SELECT payload, created_at FROM run_events
      WHERE run_id = runs.id AND type = 'run.paused' ORDER BY seq DESC LIMIT 1
    ) AS pause ON true
    WHERE runs.status = 'paused' AND pause.payload ->> 'reason' = ${PauseReason.credits}
      AND EXISTS (
        SELECT 1 FROM credit_ledger WHERE account_id = ventures.account_id AND kind = 'grant'
          AND created_at > pause.created_at - interval '1 minute'
      )
  `));
  for (const row of missed) await resumeRuns(tx, row.account_id, PauseReason.credits);
}
