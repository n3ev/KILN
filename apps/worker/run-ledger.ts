import { BudgetExceeded } from "@kiln/contracts";
import { asServiceRole, getDb, rowsOf, type Database } from "@kiln/db";
import { RunHalted } from "@kiln/runtime";
import { sql } from "drizzle-orm";

export type LedgerCategory = "model" | "image" | "tool" | "external";

/** The account has no build credits left. The run stops and resumes when it does. */
export class CreditsExhausted extends RunHalted {}

type Numeric = number | string | bigint;

function micros(value: Numeric | null | undefined): number {
  const parsed = Number(value ?? 0);
  if (!Number.isSafeInteger(parsed)) throw new Error(`Invalid persisted micros value: ${String(value)}`);
  return parsed;
}

function requireAmount(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid ledger amount: ${value}`);
}

export interface RunLedgerOptions {
  readonly runId: string;
  readonly accountId: string;
  readonly budgetMicros: number;
  readonly database?: Database;
}

/**
 * One run's budget and its account's credits. Money is reserved before a call
 * goes out and settled at its real cost afterwards.
 *
 * External spend counts against the run's budget but never against credits:
 * the customer authorises and pays for it separately.
 */
export class RunLedger {
  readonly #options: RunLedgerOptions;
  readonly #reservations = new Map<string, { category: LedgerCategory; micros: number }>();

  constructor(options: RunLedgerOptions) {
    this.#options = options;
  }

  async #transaction<T>(work: (tx: Database) => Promise<T>): Promise<T> {
    return asServiceRole(this.#options.database ?? await getDb(), work);
  }

  /** A worker that died mid-call left its reservation behind. Nothing else is running this run. */
  async clearAbandoned(): Promise<void> {
    await this.#transaction(async (tx) => void await tx.execute(sql`
      UPDATE budget_envelopes SET reserved_micros = 0 WHERE run_id = ${this.#options.runId}
    `));
  }

  async reserve(category: LedgerCategory, amount: number, ref: string): Promise<void> {
    requireAmount(amount);
    if (amount === 0 || this.#reservations.has(ref)) return;
    const { runId, accountId, budgetMicros } = this.#options;
    await this.#transaction(async (tx) => {
      // Always account before run, the order billing uses, so the two cannot deadlock.
      if (category !== "external") {
        await tx.execute(sql`SELECT id FROM accounts WHERE id = ${accountId} FOR NO KEY UPDATE`);
      }
      const totals = rowsOf<{ used: Numeric }>(await tx.execute(sql`
        WITH locked AS (SELECT id FROM runs WHERE id = ${runId} FOR UPDATE)
        SELECT COALESCE(sum(spent_micros + reserved_micros), 0) AS used
        FROM budget_envelopes WHERE run_id = (SELECT id FROM locked)
      `))[0];
      const remaining = Math.max(0, budgetMicros - micros(totals?.used));
      if (amount > remaining) throw new BudgetExceeded(category, amount, remaining, { runId });

      if (category !== "external") {
        const credits = rowsOf<{ available: Numeric }>(await tx.execute(sql`
          SELECT COALESCE((SELECT sum(delta_micros) FROM credit_ledger WHERE account_id = ${accountId}), 0)
            - COALESCE((
              SELECT sum(envelope.reserved_micros) FROM budget_envelopes AS envelope
              JOIN runs ON runs.id = envelope.run_id
              JOIN ventures ON ventures.id = runs.venture_id
              WHERE ventures.account_id = ${accountId} AND envelope.category <> 'external'
            ), 0) AS available
        `))[0];
        if (amount > micros(credits?.available)) {
          throw new CreditsExhausted(`Run ${runId} stopped: the account has too few build credits`);
        }
      }
      await tx.execute(sql`
        INSERT INTO budget_envelopes (run_id, category, limit_micros, reserved_micros, spent_micros)
        VALUES (${runId}, ${category}, ${budgetMicros}, ${amount}, 0)
        ON CONFLICT (run_id, category) DO UPDATE SET
          limit_micros = EXCLUDED.limit_micros,
          reserved_micros = budget_envelopes.reserved_micros + EXCLUDED.reserved_micros
      `);
    });
    this.#reservations.set(ref, { category, micros: amount });
  }

  /**
   * Records what a call really cost, even above its estimate: the money is
   * gone, and hiding it would only corrupt the margin. The next reservation is
   * what refuses.
   */
  async settle(ref: string, actual: number): Promise<LedgerCategory | undefined> {
    const reservation = this.#reservations.get(ref);
    if (!reservation) return undefined;
    requireAmount(actual);
    const { runId, accountId } = this.#options;
    await this.#transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE budget_envelopes SET
          reserved_micros = greatest(0, reserved_micros - ${reservation.micros}),
          spent_micros = spent_micros + ${actual}
        WHERE run_id = ${runId} AND category = ${reservation.category}
      `);
      if (actual > 0 && reservation.category !== "external") {
        await tx.execute(sql`
          INSERT INTO credit_ledger (account_id, run_id, delta_micros, kind, reason)
          VALUES (${accountId}, ${runId}, ${-actual}, 'spend', ${`${reservation.category} usage`})
        `);
      }
    });
    this.#reservations.delete(ref);
    return reservation.category;
  }

  async release(ref: string): Promise<void> {
    const reservation = this.#reservations.get(ref);
    if (!reservation) return;
    await this.#transaction(async (tx) => void await tx.execute(sql`
      UPDATE budget_envelopes SET reserved_micros = greatest(0, reserved_micros - ${reservation.micros})
      WHERE run_id = ${this.#options.runId} AND category = ${reservation.category}
    `));
    this.#reservations.delete(ref);
  }

  async recordCost(category: LedgerCategory, amount: number, ref: string, vendor: string): Promise<void> {
    await this.#transaction(async (tx) => void await tx.execute(sql`
      INSERT INTO cost_ledger (run_id, category, ref_id, amount_micros, vendor)
      VALUES (${this.#options.runId}, ${category}, ${ref}, ${amount}, ${vendor})
    `));
  }
}
