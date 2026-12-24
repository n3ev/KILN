import { RunEvent } from "@kiln/contracts";
import { rowsOf, type Database } from "@kiln/db";
import { PostgresJobQueue } from "@kiln/jobs";
import { sql } from "drizzle-orm";

/** Resuming matches on the reason, so a customer's own pause is never undone. */
export const PauseReason = {
  payment: "Payment is overdue",
  credits: "Build credits have run out",
} as const;
export type PauseReason = (typeof PauseReason)[keyof typeof PauseReason];

/**
 * Pauses an account's working runs. Queued and checkpoint-blocked runs are left
 * alone: no agent is working, and the executor refuses to start them while the
 * account is suspended.
 */
export async function pauseRuns(tx: Database, accountId: string, reason: PauseReason): Promise<void> {
  const event = RunEvent.parse({ type: "run.paused", reason });
  await tx.execute(sql`
    WITH stopped AS (
      UPDATE runs SET status = 'paused' FROM ventures
      WHERE ventures.id = runs.venture_id AND ventures.account_id = ${accountId} AND runs.status = 'running'
      RETURNING runs.id
    )
    INSERT INTO run_events (run_id, type, payload, actor)
    SELECT id, ${event.type}, ${JSON.stringify(event)}::jsonb, 'system' FROM stopped
  `);
}

export async function resumeRuns(tx: Database, accountId: string, reason: PauseReason): Promise<void> {
  const event = RunEvent.parse({ type: "run.resumed" });
  await tx.execute(sql`
    WITH resumed AS (
      UPDATE runs SET status = 'running' FROM ventures
      WHERE ventures.id = runs.venture_id AND ventures.account_id = ${accountId} AND runs.status = 'paused'
        AND (
          SELECT payload ->> 'reason' FROM run_events
          WHERE run_id = runs.id AND type = 'run.paused' ORDER BY seq DESC LIMIT 1
        ) = ${reason}
      RETURNING runs.id
    )
    INSERT INTO run_events (run_id, type, payload, actor)
    SELECT id, ${event.type}, ${JSON.stringify(event)}::jsonb, 'system' FROM resumed
  `);
  await requeueStoppedRuns(tx, accountId);
}

/**
 * Queues runs that a pause left without a worker. A run whose worker has not
 * yet reached a phase boundary still has a job; that job either carries on or
 * stops, and the hourly sweep catches the second case.
 */
export async function requeueStoppedRuns(tx: Database, accountId?: string): Promise<void> {
  const only = accountId ?? null;
  const runs = rowsOf<{ id: string }>(await tx.execute(sql`
    SELECT runs.id FROM runs
    JOIN ventures ON ventures.id = runs.venture_id
    JOIN accounts ON accounts.id = ventures.account_id
    WHERE accounts.status = 'active' AND (${only}::uuid IS NULL OR accounts.id = ${only}::uuid)
      AND (
        (runs.status = 'running' AND (
          SELECT type FROM run_events
          WHERE run_id = runs.id AND type IN ('run.started', 'run.paused', 'run.resumed')
          ORDER BY seq DESC LIMIT 1
        ) = 'run.resumed')
        OR (runs.status = 'queued' AND ${only}::uuid IS NOT NULL)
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
