export interface DashboardOrder {
  readonly placedAt: string;
  readonly status: string;
  readonly customerRef: string | null;
  readonly items: ReadonlyArray<{ readonly sku: string; readonly quantity: number; readonly grossCents: number }>;
}

export interface ProductPerformance {
  readonly sku: string;
  readonly title: string;
  readonly units: number;
  readonly revenueMicros: number;
  readonly previousUnits: number;
  /** Share of the window's product revenue, 0–1. */
  readonly share: number;
}

/** Units and revenue per SKU for the window beside the window before it, best seller first. */
export function buildProducts(
  orders: readonly DashboardOrder[],
  titles: ReadonlyMap<string, string>,
  windowStart: string,
  windowDays: number,
): ProductPerformance[] {
  const start = Date.parse(`${windowStart}T00:00:00.000Z`);
  const previousStart = start - windowDays * 86_400_000;
  const rows = new Map<string, { units: number; cents: number; previousUnits: number }>();
  for (const order of orders) {
    const placed = Date.parse(order.placedAt);
    if (placed < previousStart) continue;
    for (const item of order.items) {
      const row = rows.get(item.sku) ?? { units: 0, cents: 0, previousUnits: 0 };
      if (placed >= start) {
        row.units += item.quantity;
        row.cents += item.grossCents;
      } else {
        row.previousUnits += item.quantity;
      }
      rows.set(item.sku, row);
    }
  }
  const total = [...rows.values()].reduce((cents, row) => cents + row.cents, 0);
  return [...rows].map(([sku, row]) => ({
    sku,
    title: titles.get(sku) ?? sku,
    units: row.units,
    revenueMicros: row.cents * 10_000,
    previousUnits: row.previousUnits,
    share: total === 0 ? 0 : row.cents / total,
  })).sort((a, b) => b.revenueMicros - a.revenueMicros || a.sku.localeCompare(b.sku));
}
