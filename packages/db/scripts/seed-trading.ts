import { sql } from "drizzle-orm";
import type { Database } from "../client.js";
import { buildTrading, type DemoDay, type DemoVenture } from "../demo/index.js";

type Playbook = "physical-shopify" | "digital-product" | "local-service";

const COMMERCE: Record<Playbook, string> = {
  "physical-shopify": "shopify", "digital-product": "stripe", "local-service": "cal-com",
};

/** Cogwright's analytics connection has lapsed, so the dashboard has a real outage to be honest about. */
const LAPSED_DAYS = 3;

export async function seedTrading(tx: Database, ventureId: string, playbook: Playbook, demo: DemoVenture): Promise<number> {
  const { days, orders } = buildTrading(demo, playbook, new Date());
  const provider = COMMERCE[playbook];
  const lapsed = playbook === "local-service";

  const metric = (source: string, key: string, value: (day: DemoDay) => number, money: boolean, rows: readonly DemoDay[] = days) =>
    rows.map((day) => ({ provider: source, metric_key: key, ts: day.ts, value: value(day), currency: money ? demo.currency : null }));
  const snapshots = [
    ...metric(provider, "orders", (day) => day.orders, false),
    ...metric(provider, "units", (day) => day.units, false),
    ...metric(provider, "revenue_gross", (day) => day.grossMicros, true),
    ...metric(provider, "revenue_net", (day) => day.netMicros, true),
    ...metric(provider, "contribution_margin", (day) => day.marginMicros, true),
    ...metric("analytics", "sessions", (day) => day.sessions, false, lapsed ? days.slice(0, -LAPSED_DAYS) : days),
  ];
  await tx.execute(sql`
    INSERT INTO metric_snapshots (venture_id, provider, metric_key, ts, value, dimensions, dimensions_hash, currency)
    SELECT ${ventureId}::uuid, row.provider, row.metric_key, row.ts, row.value, '{}'::jsonb, '', row.currency
    FROM jsonb_to_recordset(${JSON.stringify(snapshots)}::jsonb)
      AS row(provider text, metric_key text, ts timestamptz, value numeric, currency text)
    ON CONFLICT DO NOTHING
  `);
  await tx.execute(sql`
    INSERT INTO orders_mirror (venture_id, provider, external_id, placed_at, gross_cents, net_cents, currency, items, customer_ref, status)
    SELECT ${ventureId}::uuid, ${provider}, row."externalId", row."placedAt", row."grossCents", row."netCents",
      ${demo.currency}, row.items, row."customerRef", 'paid'
    FROM jsonb_to_recordset(${JSON.stringify(orders)}::jsonb)
      AS row("externalId" text, "placedAt" timestamptz, "grossCents" bigint, "netCents" bigint, items jsonb, "customerRef" text)
    ON CONFLICT DO NOTHING
  `);
  await tx.execute(sql`
    INSERT INTO connections (venture_id, provider, status, last_sync_at, health)
    VALUES
      (${ventureId}, ${provider}, 'healthy', now() - interval '12 minutes', '{}'::jsonb),
      (${ventureId}, 'analytics', ${lapsed ? "expired" : "healthy"}::connection_status,
        now() - ${lapsed ? `${LAPSED_DAYS} days` : "26 minutes"}::interval, '{}'::jsonb)
  `);
  return orders.length;
}

/** What a build of this shape costs, by category. Sandbox runs are free, so these rows are labelled as demo data. */
const BUILD_COSTS = [
  ["model", "demo:deep-tier", 1_640_000], ["model", "demo:fast-tier", 420_000],
  ["image", "demo:image", 960_000], ["tool", "demo:search", 310_000], ["tool", "demo:lighthouse", 40_000],
] as const;

export async function seedCosts(tx: Database, runId: string, at: Date, scale: number): Promise<void> {
  for (const [category, vendor, amount] of BUILD_COSTS) {
    await tx.execute(sql`
      INSERT INTO cost_ledger (run_id, category, amount_micros, vendor, created_at)
      VALUES (${runId}, ${category}::cost_category, ${Math.round(amount * scale)}, ${vendor}, ${at.toISOString()})
    `);
  }
  // The run total is the ledger's total. Two sources for one number is how they drift.
  await tx.execute(sql`
    UPDATE runs SET spent_micros = (SELECT sum(amount_micros) FROM cost_ledger WHERE run_id = ${runId}) WHERE id = ${runId}
  `);
}
