import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetConfigCache } from "@kiln/config";
import { BudgetExceeded } from "@kiln/contracts";
import { asServiceRole, closeDb, getDb, rowsOf } from "@kiln/db";
import { applySchema } from "@kiln/db/migrate";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CreditsExhausted, RunLedger } from "../run-ledger.js";

const temp = mkdtempSync(join(tmpdir(), "kiln-ledger-"));
let accountId = "";
let runs: string[] = [];

const query = async <T,>(statement: ReturnType<typeof sql>): Promise<T[]> =>
  asServiceRole(await getDb(), async (tx) => rowsOf<T>(await tx.execute(statement)));
const ledger = (run = 0, budgetMicros = 1_000) => new RunLedger({ runId: runs[run]!, accountId, budgetMicros });
const balance = async () => Number((await query<{ sum: string }>(sql`
  SELECT sum(delta_micros) AS sum FROM credit_ledger WHERE account_id = ${accountId}`))[0]?.sum);

beforeAll(async () => {
  process.env["KILN_PGDATA"] = join(temp, "pgdata");
  resetConfigCache();
  await applySchema();
});

afterAll(async () => {
  await closeDb();
  delete process.env["KILN_PGDATA"];
  resetConfigCache();
  rmSync(temp, { recursive: true, force: true });
});

beforeEach(async () => {
  accountId = randomUUID();
  runs = [randomUUID(), randomUUID()];
  const ventureId = randomUUID();
  await query(sql`INSERT INTO accounts (id, name, status) VALUES (${accountId}, 'Ledger', 'active')`);
  await query(sql`INSERT INTO ventures (id, account_id, name, archetype, status, brief) VALUES (${ventureId}, ${accountId}, 'V', 'digital', 'building', '{}'::jsonb)`);
  for (const id of runs) {
    await query(sql`INSERT INTO runs (id, venture_id, playbook_id, playbook_version, status, autonomy, seed) VALUES (${id}, ${ventureId}, 'digital-product', '1', 'running', 'guided', 's')`);
  }
  await query(sql`INSERT INTO credit_ledger (account_id, delta_micros, kind, reason) VALUES (${accountId}, 600, 'grant', 'test')`);
});

describe("run ledger", () => {
  it("spends credits at the real cost, not the estimate", async () => {
    const run = ledger();
    await run.reserve("model", 500, "a");
    await run.settle("a", 120);
    expect(await balance()).toBe(480);
  });

  it("stops a run when credits run out, counting what other runs have reserved", async () => {
    await ledger(0).reserve("model", 400, "a");
    await expect(ledger(1).reserve("model", 201, "b")).rejects.toBeInstanceOf(CreditsExhausted);
    await ledger(1).reserve("tool", 200, "c");
  });

  it("fails a run that exceeds its own budget, even with credits left", async () => {
    await expect(ledger(0, 100).reserve("model", 101, "a")).rejects.toBeInstanceOf(BudgetExceeded);
  });

  it("never pays for external spend with credits", async () => {
    const run = ledger();
    await run.reserve("external", 900, "domain");
    await run.settle("domain", 900);
    expect(await balance()).toBe(600);
  });

  it("records a cost above its estimate, then refuses the next call", async () => {
    const run = ledger();
    await run.reserve("model", 100, "a");
    await run.settle("a", 700);
    expect(await balance()).toBe(-100);
    await expect(run.reserve("model", 1, "b")).rejects.toBeInstanceOf(CreditsExhausted);
  });

  it("frees what a dead worker had reserved", async () => {
    await ledger().reserve("model", 600, "a");
    const next = ledger();
    await next.clearAbandoned();
    await next.reserve("model", 600, "b");
  });
});
