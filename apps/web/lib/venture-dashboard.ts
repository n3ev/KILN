import { ProductCatalogue, type OperatingDigest } from "@kiln/contracts";
import { rowsOf } from "@kiln/db";
import { buildDashboard, buildDigest, type VentureDashboard } from "@kiln/mirror";
import { formatMicros } from "@kiln/ui/format";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { withSessionAccount } from "./session";

const DateIso = z.union([z.date(), z.string(), z.number()]).transform((value) => new Date(value).toISOString());
const Json = z.unknown().transform((value): unknown => (typeof value === "string" ? JSON.parse(value) as unknown : value));

const PointRow = z.object({
  provider: z.string(), metric_key: z.string(), ts: DateIso, value: z.union([z.string(), z.number()]).transform(Number), currency: z.string().nullable(),
});
const OrderRow = z.object({
  placed_at: DateIso, status: z.string(), customer_ref: z.string().nullable(),
  items: Json.pipe(z.array(z.object({ sku: z.string(), quantity: z.number(), grossCents: z.number() }))),
});
const ConnectionRow = z.object({
  provider: z.string(), status: z.enum(["healthy", "degraded", "expired", "revoked"]), last_sync_at: DateIso.nullable(),
});

export interface ConnectionHealth {
  provider: string;
  status: "healthy" | "degraded" | "expired" | "revoked";
  lastSyncAt: string | null;
  stale: boolean;
}

export interface VentureOverview {
  dashboard: VentureDashboard;
  digest: OperatingDigest | undefined;
  connections: ConnectionHealth[];
  latestRunId: string | null;
}

/** Metrics arrive daily, so a connection silent for longer than a day has missed one. */
const STALE_AFTER_MS = 26 * 3_600_000;

/** SKU to buyer-facing title, across the shapes a catalogue can take. */
function titlesFrom(content: unknown): Map<string, string> {
  const parsed = ProductCatalogue.safeParse(content);
  if (!parsed.success) return new Map();
  return new Map([
    ...parsed.data.products.flatMap((product) => product.variants.map((variant): [string, string] => [variant.sku, product.title])),
    ...parsed.data.digitalDeliverables.map((item): [string, string] => [item.handle, item.title]),
    ...parsed.data.services.map((item): [string, string] => [item.handle, item.title]),
  ]);
}

export async function getVentureOverview(ventureId: string, now = new Date()): Promise<VentureOverview | undefined> {
  if (!z.string().uuid().safeParse(ventureId).success) return undefined;
  return withSessionAccount(async (tx, session) => {
    const owned = sql`FROM ventures v WHERE v.id = ${ventureId} AND v.account_id = ${session.accountId}`;
    if (rowsOf(await tx.execute(sql`SELECT v.id ${owned}`)).length === 0) return undefined;

    const points = rowsOf<unknown>(await tx.execute(sql`
      SELECT provider, metric_key, ts, value, currency FROM metric_snapshots
      WHERE venture_id IN (SELECT v.id ${owned}) AND dimensions = '{}'::jsonb AND ts > now() - interval '62 days'
    `)).map((row) => PointRow.parse(row));
    const orders = rowsOf<unknown>(await tx.execute(sql`
      SELECT placed_at, status, customer_ref, items FROM orders_mirror
      WHERE venture_id IN (SELECT v.id ${owned}) AND placed_at > now() - interval '62 days'
    `)).map((row) => OrderRow.parse(row));
    const connections = rowsOf<unknown>(await tx.execute(sql`
      SELECT provider, status::text AS status, last_sync_at FROM connections
      WHERE venture_id IN (SELECT v.id ${owned}) ORDER BY provider
    `)).map((row) => ConnectionRow.parse(row));
    const catalogue = rowsOf<{ content: unknown }>(await tx.execute(sql`
      SELECT content FROM artifacts WHERE venture_id IN (SELECT v.id ${owned})
        AND type = 'product_catalogue' AND status = 'accepted' ORDER BY created_at DESC, version DESC LIMIT 1
    `))[0];
    const run = rowsOf<{ id: string }>(await tx.execute(sql`
      SELECT id FROM runs WHERE venture_id IN (SELECT v.id ${owned}) ORDER BY created_at DESC LIMIT 1
    `))[0];

    const health = connections.map((row): ConnectionHealth => ({
      provider: row.provider, status: row.status, lastSyncAt: row.last_sync_at,
      stale: row.status !== "healthy" || row.last_sync_at === null || now.getTime() - Date.parse(row.last_sync_at) > STALE_AFTER_MS,
    }));
    const dashboard = buildDashboard({
      points: points.map((row) => ({ provider: row.provider, metricKey: row.metric_key, ts: row.ts, value: row.value, currency: row.currency })),
      orders: orders.map((row) => ({ placedAt: row.placed_at, status: row.status, customerRef: row.customer_ref, items: row.items })),
      titles: titlesFrom(catalogue ? Json.parse(catalogue.content) : undefined),
      now,
    });
    const oldestSyncAt = health.flatMap(({ lastSyncAt }) => lastSyncAt ?? []).sort()[0];
    return {
      dashboard, connections: health, latestRunId: run?.id ?? null,
      digest: buildDigest({
        ventureId, dashboard, now,
        staleProviders: health.filter(({ stale }) => stale).map(({ provider }) => provider),
        ...(oldestSyncAt ? { oldestSyncAt } : {}),
        money: (micros) => dashboard.currency ? formatMicros(micros, dashboard.currency) : "an amount with no currency recorded",
      }),
    };
  });
}
