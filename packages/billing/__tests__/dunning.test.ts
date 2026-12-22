import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetConfigCache } from "@kiln/config";
import { asServiceRole, closeDb, getDb, rowsOf } from "@kiln/db";
import { applySchema } from "@kiln/db/migrate";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { accountStanding, sweepDunning, type StandingRow } from "../dunning.js";
import { PLAN_CATALOGUE } from "../plans.js";
import { processStripeEvent } from "../processor.js";

const temp = mkdtempSync(join(tmpdir(), "kiln-dunning-"));
const planId = randomUUID();
let accountId = "";
let live = "";
let archived = "";
let running = "";
let ownPause = "";
let queued = "";
let customer = "";
let sub = "";

const start = new Date("2026-06-01T00:00:00Z");
const day = (n: number) => new Date(start.getTime() + n * 86_400_000);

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

const service = async <T,>(query: ReturnType<typeof sql>): Promise<T[]> =>
  asServiceRole(await getDb(), async (tx) => rowsOf<T>(await tx.execute(query)));
const sweep = async (now: Date) => asServiceRole(await getDb(), (tx) => sweepDunning(tx, now));

let events = 0;
async function stripe(type: string, at: Date, object: Record<string, unknown>): Promise<void> {
  const eventId = `evt_dunning_${++events}`;
  const event = { id: eventId, type, created: at.getTime() / 1_000, livemode: false, data: { object } };
  await service(sql`INSERT INTO stripe_events (id, type, payload) VALUES (${eventId}, ${type}, ${JSON.stringify(event)}::jsonb)`);
  await processStripeEvent(eventId);
}
const invoice = (type: string, at: Date) =>
  stripe(type, at, { customer, parent: { subscription_details: { subscription: sub } } });
const subscription = (type: string, at: Date, status: string, subscriptionId = sub) =>
  stripe(type, at, { id: subscriptionId, customer, status, metadata: { kiln_account_id: accountId, kiln_plan_id: planId } });

const account = async () => (await service<StandingRow>(sql`
  SELECT status::text AS status, plan_id, payment_failed_at, billing_paused_at, retention_notice_at
  FROM accounts WHERE id = ${accountId}`))[0]!;
const standing = async () => accountStanding(await account());
const ventureStatus = async (ventureId: string) =>
  (await service<{ status: string }>(sql`SELECT status::text AS status FROM ventures WHERE id = ${ventureId}`))[0]?.status;
const runStatus = async (runId: string) =>
  (await service<{ status: string }>(sql`SELECT status::text AS status FROM runs WHERE id = ${runId}`))[0]?.status;
const runJobs = async () => (await service<{ run: string }>(sql`
  SELECT payload ->> 'runId' AS run FROM job_queue WHERE name = 'run.execute' AND payload ->> 'runId' IN (${running}, ${ownPause}, ${queued})`)).map((row) => row.run).sort();

beforeEach(async () => {
  // Fresh ids each time: the audit log is append-only, so accounts cannot be deleted.
  [accountId, live, archived, running, ownPause, queued] = Array.from({ length: 6 }, () => randomUUID()) as [string, string, string, string, string, string];
  customer = `cus_${accountId}`;
  sub = `sub_${accountId}`;
  await service(sql`INSERT INTO plans (id, name, price_weekly_cents, entitlements)
    VALUES (${planId}, 'Dunning', 1000, ${JSON.stringify(PLAN_CATALOGUE[0]!.entitlements)}::jsonb) ON CONFLICT DO NOTHING`);
  await service(sql`UPDATE accounts SET status = 'closed'`);
  await service(sql`INSERT INTO accounts (id, name, status) VALUES (${accountId}, 'Dunning', 'trialing')`);
  for (const [ventureId, status] of [[live, "live"], [archived, "archived"]] as const) {
    await service(sql`INSERT INTO ventures (id, account_id, name, archetype, status, brief)
      VALUES (${ventureId}, ${accountId}, 'V', 'digital', ${status}, '{}'::jsonb)`);
  }
  for (const [runId, status] of [[running, "running"], [ownPause, "paused"], [queued, "queued"]] as const) {
    await service(sql`INSERT INTO runs (id, venture_id, playbook_id, playbook_version, status, autonomy, seed)
      VALUES (${runId}, ${live}, 'digital-product', '1', ${status}, 'guided', 's')`);
  }
  await subscription("customer.subscription.created", start, "active");
});

describe("dunning", () => {
  it("gives seven days' grace from the first failure, whatever the retries", async () => {
    await invoice("invoice.payment_failed", day(1));
    await invoice("invoice.payment_failed", day(4));
    expect(await standing()).toEqual({ state: "grace", pausesAt: day(8).toISOString() });

    await sweep(day(7));
    expect((await standing()).state).toBe("grace");
    expect(await ventureStatus(live)).toBe("live");

    await sweep(day(8));
    expect((await standing()).state).toBe("paused");
  });

  it("stops ventures and agents at the pause, and restores exactly those on payment", async () => {
    await invoice("invoice.payment_failed", day(1));
    await sweep(day(9));
    expect(await account()).toMatchObject({ status: "suspended" });
    expect(await ventureStatus(live)).toBe("paused");
    expect(await ventureStatus(archived)).toBe("archived");
    expect(await runStatus(running)).toBe("paused");

    await invoice("invoice.paid", day(10));
    expect(await standing()).toEqual({ state: "good" });
    expect(await account()).toMatchObject({ status: "active" });
    expect(await ventureStatus(live)).toBe("live");
    expect(await runStatus(running)).toBe("running");
    expect(await runStatus(ownPause)).toBe("paused");
    expect(await runJobs()).toEqual([running, queued].sort());
  });

  it("queues a resumed run whose worker stopped after the payment arrived", async () => {
    await service(sql`INSERT INTO job_queue (name, payload, status) VALUES ('run.execute', ${JSON.stringify({ runId: running })}::jsonb, 'running')`);
    await invoice("invoice.payment_failed", day(1));
    await sweep(day(9));
    await invoice("invoice.paid", day(10));
    expect(await runJobs()).toEqual([running, queued].sort());

    await service(sql`UPDATE job_queue SET status = 'completed'`);
    await sweep(day(10));
    expect((await runJobs()).filter((run) => run === running)).toHaveLength(2);
  });

  it("sends one retention notice after thirty days paused", async () => {
    await invoice("invoice.payment_failed", day(1));
    await sweep(day(8));
    expect(await sweep(day(37))).toEqual({ paused: 0, noticed: 0 });
    expect(await sweep(day(38))).toEqual({ paused: 0, noticed: 1 });
    expect(await sweep(day(39))).toEqual({ paused: 0, noticed: 0 });
    expect(await standing()).toMatchObject({ state: "paused", retentionNotice: true });
  });

  it("ignores a failure delivered after the payment that settled it", async () => {
    await invoice("invoice.paid", day(3));
    await invoice("invoice.payment_failed", day(2));
    expect(await standing()).toEqual({ state: "good" });
  });

  it("never lifts a suspension an operator imposed", async () => {
    await service(sql`UPDATE accounts SET status = 'suspended' WHERE id = ${accountId}`);
    await invoice("invoice.paid", day(2));
    expect(await account()).toMatchObject({ status: "suspended" });
  });

  it("pauses when the subscription ends and restores on a new one", async () => {
    await subscription("customer.subscription.deleted", day(2), "canceled");
    expect(await account()).toMatchObject({ plan_id: null, status: "suspended" });
    expect(await standing()).toMatchObject({ state: "paused", subscribed: false });

    await subscription("customer.subscription.created", day(3), "active", `${sub}_new`);
    expect(await account()).toMatchObject({ plan_id: planId, status: "active" });
    expect(await ventureStatus(live)).toBe("live");
  });
});
