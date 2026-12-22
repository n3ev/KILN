import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetConfigCache } from "@kiln/config";
import { asServiceRole, closeDb, getDb, rowsOf, type Database } from "@kiln/db";
import { applySchema } from "@kiln/db/migrate";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { creditSummary, grantWeeklyCredits, sweepCredits } from "../credits.js";
import { PLAN_CATALOGUE } from "../plans.js";
import { processStripeEvent } from "../processor.js";
import { PauseReason } from "../run-control.js";

const temp = mkdtempSync(join(tmpdir(), "kiln-credits-"));
const [founder, operator] = [randomUUID(), randomUUID()];
const start = new Date("2026-06-01T00:00:00Z");
const day = (n: number) => new Date(start.getTime() + n * 86_400_000);
let accountId = "";

const service = async <T,>(work: (tx: Database) => Promise<T>): Promise<T> => asServiceRole(await getDb(), work);
const query = <T,>(statement: ReturnType<typeof sql>) => service(async (tx) => rowsOf<T>(await tx.execute(statement)));
const grant = (at: Date) => service((tx) => grantWeeklyCredits(tx, accountId, at));
const summary = () => service((tx) => creditSummary(tx, accountId));
const spend = (credits: number) => query(sql`
  INSERT INTO credit_ledger (account_id, delta_micros, kind, reason) VALUES (${accountId}, ${-credits * 1_000}, 'spend', 'test')`);

async function topUp(paymentStatus: string, type = "checkout.session.completed"): Promise<void> {
  const id = `evt_${randomUUID()}`;
  const event = { id, type, created: Math.floor(Date.now() / 1_000), livemode: false, data: { object: {
    id: "cs_1", mode: "payment", payment_status: paymentStatus, customer: `cus_${accountId}`,
    metadata: { kiln_account_id: accountId, kiln_credit_micros: "12500000" },
  } } };
  await query(sql`INSERT INTO stripe_events (id, type, payload) VALUES (${id}, ${type}, ${JSON.stringify(event)}::jsonb)`);
  await processStripeEvent(id);
}

beforeAll(async () => {
  process.env["KILN_PGDATA"] = join(temp, "pgdata");
  resetConfigCache();
  await applySchema();
  for (const [id, plan] of [[founder, PLAN_CATALOGUE[0]!], [operator, PLAN_CATALOGUE[1]!]] as const) {
    await query(sql`INSERT INTO plans (id, name, price_weekly_cents, entitlements)
      VALUES (${id}, ${plan.name}, ${plan.priceWeeklyCents}, ${JSON.stringify(plan.entitlements)}::jsonb)`);
  }
});

afterAll(async () => {
  await closeDb();
  delete process.env["KILN_PGDATA"];
  resetConfigCache();
  rmSync(temp, { recursive: true, force: true });
});

beforeEach(async () => {
  accountId = randomUUID();
  await query(sql`UPDATE accounts SET status = 'closed'`);
  await query(sql`INSERT INTO accounts (id, name, status, plan_id) VALUES (${accountId}, 'Credits', 'active', ${founder})`);
});

describe("build credits", () => {
  it("grants once a week and carries unused credits over", async () => {
    await grant(day(0));
    await grant(day(6));
    expect(await summary()).toEqual({ balance: 50_000, weekly: 50_000, state: "ok" });
    await grant(day(7));
    expect((await summary()).balance).toBe(100_000);
  });

  it("grants only the difference on an upgrade, and nothing on a downgrade", async () => {
    await grant(day(0));
    await query(sql`UPDATE accounts SET plan_id = ${operator} WHERE id = ${accountId}`);
    await grant(day(2));
    expect((await summary()).balance).toBe(200_000);
    await query(sql`UPDATE accounts SET plan_id = ${founder} WHERE id = ${accountId}`);
    await grant(day(3));
    expect((await summary()).balance).toBe(200_000);
  });

  it("grants nothing while payment is overdue", async () => {
    await query(sql`UPDATE accounts SET status = 'past_due' WHERE id = ${accountId}`);
    await grant(day(0));
    expect((await summary()).balance).toBe(0);
  });

  it("warns once eighty percent of the week is used", async () => {
    await grant(day(0));
    await spend(39_999);
    expect((await summary()).state).toBe("ok");
    await spend(1);
    expect((await summary()).state).toBe("low");
  });

  it("adds a top-up only when it is paid, and resumes the build it was bought for", async () => {
    const [ventureId, runId] = [randomUUID(), randomUUID()];
    await query(sql`INSERT INTO ventures (id, account_id, name, archetype, status, brief) VALUES (${ventureId}, ${accountId}, 'V', 'digital', 'building', '{}'::jsonb)`);
    await query(sql`INSERT INTO runs (id, venture_id, playbook_id, playbook_version, status, autonomy, seed) VALUES (${runId}, ${ventureId}, 'digital-product', '1', 'paused', 'guided', 's')`);
    await query(sql`INSERT INTO run_events (run_id, type, payload, actor)
      VALUES (${runId}, 'run.paused', ${JSON.stringify({ type: "run.paused", reason: PauseReason.credits })}::jsonb, 'system')`);
    const jobs = () => query<{ id: string }>(sql`SELECT id FROM job_queue WHERE payload ->> 'runId' = ${runId}`);

    await topUp("unpaid");
    expect(await summary()).toMatchObject({ balance: 0, state: "out" });
    expect(await jobs()).toHaveLength(0);

    await topUp("paid", "checkout.session.async_payment_succeeded");
    expect((await summary()).balance).toBe(12_500);
    expect(await jobs()).toHaveLength(1);
    expect((await query<{ status: string }>(sql`SELECT status::text AS status FROM runs WHERE id = ${runId}`))[0]?.status).toBe("running");

    // The sweep must not queue the same run twice.
    await service((tx) => sweepCredits(tx));
    expect(await jobs()).toHaveLength(1);
  });
});
