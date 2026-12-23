import { OperatingDigest } from "@kiln/contracts";
import { describe, expect, it } from "vitest";
import { buildDashboard, buildDigest, daysEnding, type DashboardOrder, type DashboardPoint } from "../index.js";

const now = new Date("2026-08-01T10:00:00.000Z");
const ventureId = "11111111-1111-4111-8111-111111111111";
const money = (micros: number) => `$${Math.round(micros / 1_000_000)}`;
const history = daysEnding("2026-07-31", 60);

const series = (provider: string, metricKey: string, value: (index: number) => number | null, currency: string | null = null): DashboardPoint[] =>
  history.flatMap((day, index) => {
    const amount = value(index);
    return amount === null ? [] : [{ provider, metricKey, ts: `${day}T00:00:00.000Z`, value: amount, currency }];
  });

const steady = [
  ...series("shopify", "revenue_gross", (index) => (index < 30 ? 100 : 110) * 1_000_000, "USD"),
  ...series("shopify", "orders", (index) => (index < 30 ? 10 : 11)),
  ...series("analytics", "sessions", (index) => (index < 30 ? 400 : 440)),
];

const order = (day: string, sku: string, customerRef: string, status = "paid"): DashboardOrder => ({
  placedAt: `${day}T12:00:00.000Z`, status, customerRef, items: [{ sku, quantity: 1, grossCents: 1_000 }],
});

const digest = (points: DashboardPoint[], orders: DashboardOrder[] = []) =>
  buildDigest({ ventureId, dashboard: buildDashboard({ points, orders, now }), staleProviders: [], now, money });

describe("venture dashboard", () => {
  it("compares complete days only and never counts today", () => {
    const today: DashboardPoint = { provider: "shopify", metricKey: "orders", ts: "2026-08-01T00:00:00.000Z", value: 999, currency: null };
    const view = buildDashboard({ points: [...steady, today], orders: [], now });
    expect(view.yesterday).toBe("2026-07-31");
    expect(view.metrics.orders).toMatchObject({ total: 330, previousTotal: 300, yesterday: 11 });
    expect(view.metrics.orders?.deltaPct).toBeCloseTo(10);
  });

  it("does not double revenue that two providers both report", () => {
    const view = buildDashboard({ points: [...series("stripe", "revenue_gross", () => 110_000_000, "USD"), ...steady], orders: [], now });
    expect(view.metrics.revenue_gross).toMatchObject({ provider: "shopify", total: 3_300_000_000 });
  });

  it("keeps a missing day distinct from a zero day", () => {
    const view = buildDashboard({ points: series("shopify", "orders", (index) => (index === 59 ? null : index === 58 ? 0 : 4)), orders: [], now });
    expect(view.metrics.orders?.days.slice(-2).map(({ value }) => value)).toEqual([0, null]);
    expect(view.metrics.orders?.yesterday).toBeNull();
  });

  it("offers no comparison when the earlier period is mostly absent", () => {
    const view = buildDashboard({ points: series("shopify", "orders", (index) => (index < 20 ? null : 5)), orders: [], now });
    expect(view.metrics.orders?.previousTotal).toBeNull();
    expect(view.metrics.orders?.deltaPct).toBeNull();
  });

  it("recomputes conversion from its parts", () => {
    expect(buildDashboard({ points: steady, orders: [], now }).conversion?.rate).toBeCloseTo(330 / 13_200);
  });

  it("does not read a lapse in analytics as a conversion gain", () => {
    const lapsed = steady.filter(({ metricKey, ts }) => metricKey !== "sessions" || new Date(ts).toISOString() < "2026-07-28");
    expect(lapsed.length).toBeLessThan(steady.length);
    expect(buildDashboard({ points: lapsed, orders: [], now }).conversion?.rate).toBeCloseTo(330 / 13_200);
  });

  it("ranks products, names them from the catalogue, and ignores cancelled orders", () => {
    const view = buildDashboard({
      points: steady, now, titles: new Map([["A", "Ash Dish"]]),
      orders: [order("2026-07-30", "A", "c1"), order("2026-07-29", "A", "c1"), order("2026-07-29", "B", "c2"), order("2026-07-28", "B", "c3", "cancelled"), order("2026-06-15", "B", "c2")],
    });
    expect(view.products).toMatchObject([{ sku: "A", title: "Ash Dish", units: 2 }, { sku: "B", title: "B", units: 1, previousUnits: 1 }]);
    expect(view.funnel.at(-1)).toMatchObject({ value: 1, rate: 0.5 });
  });
});

describe("operator digest", () => {
  it("is three sentences whose numbers are the readings", () => {
    const result = digest(steady);
    expect(OperatingDigest.safeParse(result).success).toBe(true);
    expect(result?.narrative.split(/(?<=\.)\s+(?=[A-Z])/)).toHaveLength(3);
    expect(result?.narrative).toContain("$110 from 11 orders");
    expect(result?.narrative).toContain("$3300, up 10%");
    expect(result?.readings.find(({ key }) => key === "revenue_gross")?.value).toBe(3_300_000_000);
  });

  it("proposes nothing when nothing has moved", () => {
    expect(digest(steady)?.proposals).toMatchObject([{ kind: "no-action" }]);
  });

  it("names the product losing the most sales", () => {
    const orders = [
      ...daysEnding("2026-06-25", 12).map((day, index) => order(day, "B", `p${index}`)),
      ...daysEnding("2026-07-30", 3).map((day, index) => order(day, "B", `n${index}`)),
    ];
    expect(digest(steady, orders)?.proposals[0]).toMatchObject({ kind: "creative-refresh", id: "product-drop:B" });
  });

  it("flags a collapse in conversion", () => {
    const points = [...steady.filter(({ metricKey }) => metricKey !== "sessions"), ...series("analytics", "sessions", (index) => (index < 30 ? 400 : 800))];
    expect(digest(points)?.proposals[0]).toMatchObject({ kind: "investigate" });
  });

  it("reports a gap as a gap and marks the data incomplete", () => {
    const result = digest(series("shopify", "revenue_gross", (index) => (index === 59 ? null : 5_000_000), "USD"));
    expect(result?.narrative).toContain("No revenue figure has arrived");
    expect(result?.anomalies[0]?.kind).toBe("data-gap");
    expect(result?.dataHealth.complete).toBe(false);
  });

  it("detects a drop outside the ordinary daily range", () => {
    const result = digest(series("shopify", "orders", (index) => (index === 59 ? 1 : 20 + (index % 3))));
    expect(result?.anomalies).toMatchObject([{ kind: "drop", severity: "warning" }]);
  });

  it("stays silent with no readings", () => {
    expect(digest([])).toBeUndefined();
  });
});
