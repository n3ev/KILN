import { METRICS, type MetricKey } from "@kiln/contracts";
import { buildProducts, type DashboardOrder, type ProductPerformance } from "./products.js";

/**
 * The venture dashboard read model — CLAUDE.md §13.
 *
 * Pure: rows and a clock in, one view out. The page renders it and the digest
 * interprets it, so a sentence and the figure beside it cannot disagree.
 */

const DAY_MS = 86_400_000;

export interface DashboardPoint {
  readonly provider: string;
  readonly metricKey: string;
  readonly ts: string;
  readonly value: number;
  readonly currency: string | null;
}

/** A missing day is `null`, never zero. No data and no sales are different facts. */
export interface DayValue {
  readonly day: string;
  readonly value: number | null;
}

export interface MetricSummary {
  readonly key: MetricKey;
  readonly provider: string;
  readonly total: number;
  readonly previousTotal: number | null;
  readonly deltaPct: number | null;
  readonly yesterday: number | null;
  /** Mean of the seven complete days before yesterday. */
  readonly baseline: number | null;
  readonly days: readonly DayValue[];
  readonly previousDays: readonly DayValue[];
}

export interface FunnelStep {
  readonly label: string;
  readonly value: number;
  /** Share of the step before it. */
  readonly rate: number | null;
}

export interface VentureDashboard {
  readonly windowDays: number;
  readonly yesterday: string;
  readonly currency: string | null;
  readonly metrics: Readonly<Partial<Record<MetricKey, MetricSummary>>>;
  readonly conversion: { readonly rate: number; readonly previousRate: number | null } | null;
  readonly averageOrder: { readonly value: number; readonly previous: number | null } | null;
  readonly funnel: readonly FunnelStep[];
  readonly products: readonly ProductPerformance[];
}

export interface DashboardInput {
  readonly points: readonly DashboardPoint[];
  readonly orders: readonly DashboardOrder[];
  readonly titles?: ReadonlyMap<string, string>;
  readonly now: Date;
  readonly windowDays?: number;
}

/**
 * Shopify and Stripe both report revenue for the same sale. Adding them would
 * double it, so each metric is read from exactly one provider: the first here
 * that has reported it. The storefront outranks the processor because it sees
 * every payment method; analytics is the only honest source of sessions.
 */
const PRECEDENCE: readonly string[] = ["shopify", "cal-com", "stripe", "analytics", "ads", "resend", "kiln"];
const SESSION_PRECEDENCE: readonly string[] = ["analytics", "shopify"];

const rank = (order: readonly string[], provider: string): number => {
  const index = order.indexOf(provider);
  return index === -1 ? order.length : index;
};

export const dayOf = (value: string | number | Date): string => new Date(value).toISOString().slice(0, 10);

export function daysEnding(lastDay: string, count: number): string[] {
  const end = Date.parse(`${lastDay}T00:00:00.000Z`);
  return Array.from({ length: count }, (_, index) => dayOf(end - (count - 1 - index) * DAY_MS));
}

export function percentChange(current: number, previous: number | null): number | null {
  return previous === null || previous === 0 ? null : ((current - previous) / previous) * 100;
}

/**
 * Divides only across days on which both sides reported. If analytics lapsed for
 * three days, thirty days of orders over twenty-seven of sessions would show a
 * conversion gain that never happened.
 */
function pairedRatio(top: readonly DayValue[] | undefined, bottom: readonly DayValue[] | undefined): number | null {
  let above = 0;
  let below = 0;
  top?.forEach(({ value }, index) => {
    const other = bottom?.[index]?.value;
    if (value === null || other === null || other === undefined) return;
    above += value;
    below += other;
  });
  return below === 0 ? null : above / below;
}

const reported = (days: readonly DayValue[]): number[] => days.flatMap(({ value }) => (value === null ? [] : [value]));
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

function summarise(key: MetricKey, points: readonly DashboardPoint[], yesterday: string, windowDays: number): MetricSummary | undefined {
  const order = key === "sessions" ? SESSION_PRECEDENCE : PRECEDENCE;
  const provider = [...new Set(points.map((point) => point.provider))].sort((a, b) => rank(order, a) - rank(order, b))[0];
  if (provider === undefined) return undefined;

  const byDay = new Map<string, number>();
  for (const point of points) {
    if (point.provider !== provider) continue;
    const day = dayOf(point.ts);
    byDay.set(day, (byDay.get(day) ?? 0) + point.value);
  }
  const all = daysEnding(yesterday, windowDays * 2).map((day): DayValue => ({ day, value: byDay.get(day) ?? null }));
  const previousDays = all.slice(0, windowDays);
  const days = all.slice(windowDays);
  const total = sum(reported(days));
  // A comparison needs a comparable period. A venture that launched ten days
  // ago is not "up 400%"; it has nothing to be up on.
  const comparable = reported(previousDays).length >= windowDays * 0.8;
  const previousTotal = comparable ? sum(reported(previousDays)) : null;
  const trailing = reported(all.slice(-8, -1));
  return {
    key, provider, total, previousTotal,
    deltaPct: percentChange(total, previousTotal),
    yesterday: byDay.get(yesterday) ?? null,
    baseline: trailing.length > 0 ? sum(trailing) / trailing.length : null,
    days, previousDays,
  };
}

/** Only metrics that may be added across days. Ratios are recomputed from parts. */
const isAdditive = (key: MetricKey): boolean => METRICS[key].aggregation === "sum";

export function buildDashboard(input: DashboardInput): VentureDashboard {
  const windowDays = input.windowDays ?? 30;
  // Today is still happening; the last complete UTC day is the honest headline.
  const yesterday = dayOf(input.now.getTime() - DAY_MS);
  const metrics: Partial<Record<MetricKey, MetricSummary>> = {};
  for (const key of Object.keys(METRICS) as MetricKey[]) {
    if (!isAdditive(key)) continue;
    const summary = summarise(key, input.points.filter((point) => point.metricKey === key), yesterday, windowDays);
    if (summary) metrics[key] = summary;
  }

  const { sessions, orders, revenue_gross: revenue } = metrics;
  const ratio = (top: number | null | undefined, bottom: number | null | undefined): number | null =>
    top === null || top === undefined || !bottom ? null : top / bottom;
  const rate = pairedRatio(orders?.days, sessions?.days);
  const average = ratio(revenue?.total, orders?.total);

  const windowStart = daysEnding(yesterday, windowDays)[0] ?? yesterday;
  const paid = input.orders.filter((order) => order.status !== "cancelled" && dayOf(order.placedAt) <= yesterday);
  const current = paid.filter((order) => dayOf(order.placedAt) >= windowStart);
  const customers = new Map<string, number>();
  for (const order of current) if (order.customerRef) customers.set(order.customerRef, (customers.get(order.customerRef) ?? 0) + 1);
  const returning = [...customers.values()].filter((count) => count > 1).length;

  const funnel: FunnelStep[] = [];
  if (sessions) funnel.push({ label: "Sessions", value: sessions.total, rate: null });
  if (orders) funnel.push({ label: "Orders", value: orders.total, rate });
  if (customers.size > 0) {
    funnel.push({ label: "Customers who ordered twice", value: returning, rate: returning / customers.size });
  }

  return {
    windowDays, yesterday,
    currency: input.points.find((point) => point.metricKey === "revenue_gross" && point.currency)?.currency ?? null,
    metrics,
    conversion: rate === null ? null : { rate, previousRate: sessions?.previousTotal == null || orders?.previousTotal == null ? null : pairedRatio(orders.previousDays, sessions.previousDays) },
    averageOrder: average === null ? null : { value: average, previous: ratio(revenue?.previousTotal, orders?.previousTotal) },
    funnel,
    products: buildProducts(paid, input.titles ?? new Map(), windowStart, windowDays),
  };
}
