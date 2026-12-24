import { createHmac, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { expect, type APIRequestContext } from "@playwright/test";
import type Postgres from "postgres";

// The driver belongs to @kiln/db, not to the workspace root these specs run from.
const postgres = createRequire(new URL("../../packages/db/package.json", import.meta.url))("postgres") as typeof Postgres;

/** Runs against the database scripts/e2e-server.sh gave the servers. */
export async function withDatabase<T>(work: (sql: Postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(process.env["DATABASE_URL"] ?? "postgresql://kiln:kiln@127.0.0.1:5432/kiln", { max: 1 });
  try {
    return await work(sql);
  } finally {
    await sql.end();
  }
}

/** Delivers a Stripe event the way Stripe does: signed, to the public webhook. */
export async function deliverStripeEvent(
  request: APIRequestContext,
  app: string,
  type: string,
  object: Record<string, unknown>,
): Promise<void> {
  const created = Math.floor(Date.now() / 1_000);
  const body = JSON.stringify({ id: `evt_${randomUUID()}`, type, created, livemode: false, data: { object } });
  // The sandbox billing adapter's fixed secret. Live mode refuses to use it.
  const signature = createHmac("sha256", "kiln-local-webhook-secret").update(`${created}.${body}`).digest("hex");
  const response = await request.post(`${app}/api/stripe/webhook`, {
    headers: { "content-type": "application/json", "stripe-signature": `t=${created},v1=${signature}` },
    data: body,
  });
  expect(response.status(), await response.text()).toBe(200);
}
