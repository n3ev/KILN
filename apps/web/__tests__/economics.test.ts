import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLAN_CATALOGUE } from "@kiln/billing";
import { resetConfigCache } from "@kiln/config";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const operator = vi.fn(async () => undefined);
vi.mock("../lib/session", () => ({ requireOperatorSession: operator }));

const temp = mkdtempSync(join(tmpdir(), "kiln-economics-"));
process.env["KILN_PGDATA"] = join(temp, "pgdata");
const planId = randomUUID();
let db: typeof import("@kiln/db");
let economics: typeof import("../lib/economics");
const run = async (statement: ReturnType<typeof sql>) =>
  db.asServiceRole(await db.getDb(), async (tx) => void await tx.execute(statement));

async function account(name: string, costs: readonly (readonly [string, number])[]): Promise<void> {
  const [accountId, ventureId, runId] = [randomUUID(), randomUUID(), randomUUID()];
  await run(sql`INSERT INTO accounts (id, name, status, plan_id) VALUES (${accountId}, ${name}, 'active', ${planId})`);
  await run(sql`INSERT INTO subscriptions (account_id, plan_id) VALUES (${accountId}, ${planId})`);
  await run(sql`INSERT INTO ventures (id, account_id, name, archetype, status, brief) VALUES (${ventureId}, ${accountId}, ${name}, 'digital', 'live', '{}'::jsonb)`);
  await run(sql`INSERT INTO runs (id, venture_id, playbook_id, playbook_version, status, autonomy, seed) VALUES (${runId}, ${ventureId}, 'digital-product', '1', 'succeeded', 'guided', 's')`);
  for (const [category, micros] of costs) {
    await run(sql`INSERT INTO cost_ledger (run_id, category, amount_micros, vendor) VALUES (${runId}, ${category}::cost_category, ${micros}, 'test')`);
  }
}

beforeAll(async () => {
  resetConfigCache();
  db = await import("@kiln/db");
  await (await import("@kiln/db/migrate")).applySchema();
  economics = await import("../lib/economics");
  const plan = PLAN_CATALOGUE[0]!;
  await run(sql`INSERT INTO plans (id, name, price_weekly_cents, entitlements)
    VALUES (${planId}, 'Founder', ${plan.priceWeeklyCents}, ${JSON.stringify(plan.entitlements)}::jsonb)`);
  await account("Cheap", [["model", 9_000_000], ["external", 500_000_000]]);
  // The spec's own example: $340 of tokens against a $199 plan.
  await account("Costly", [["model", 339_000_000], ["image", 1_000_000]]);
});

afterAll(async () => {
  await db.closeDb();
  delete process.env["KILN_PGDATA"];
  resetConfigCache();
  rmSync(temp, { recursive: true, force: true });
});

it("puts the account that loses money first, and leaves external spend out of margin", async () => {
  const view = await economics.operatorEconomics();
  expect(view.accounts.map(({ name, margin }) => [name, margin])).toEqual([["Costly", -141_000_000], ["Cheap", 190_000_000]]);
  expect(view.accounts[0]?.creditShare).toBeCloseTo(6.8);
  expect(view.expensiveRuns[0]).toMatchObject({ venture: "Cheap", model: 9_000_000, external: 500_000_000 });
  expect(view.archetypes).toEqual([{ archetype: "digital", ventures: 2, cost: 349_000_000 }]);
  expect(view.cohorts).toEqual([expect.objectContaining({ signups: 2, subscribed: 2, paying: 2, revenue: 398_000_000 })]);
});

it("refuses anyone but an operator before reading a row", async () => {
  operator.mockRejectedValueOnce(new Error("Operator access required."));
  await expect(economics.operatorEconomics()).rejects.toThrow("Operator access required.");
});
