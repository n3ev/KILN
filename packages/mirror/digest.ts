import { OperatingDigest, type ActionProposal, type MetricKey } from "@kiln/contracts";
import { percentChange, type MetricSummary, type VentureDashboard } from "./dashboard.js";

/**
 * The deterministic operator digest.
 *
 * Three sentences and at most one proposal, derived from the dashboard with no
 * model call. It exists so the digest is truthful with no API key, and it is
 * the floor the Operator agent has to beat: a written narrative may say more
 * than this, but it may not contradict the readings attached here.
 */

export interface DigestInput {
  readonly ventureId: string;
  readonly dashboard: VentureDashboard;
  readonly staleProviders: readonly string[];
  readonly oldestSyncAt?: string;
  readonly now: Date;
  /** Injected because money is formatted in exactly one place, and it is not here. */
  readonly money: (micros: number) => string;
}

type Anomaly = OperatingDigest["anomalies"][number];

/** Below this a move is noise and gets called flat. */
const FLAT_PCT = 3;
const PRODUCT_DROP_PCT = -30;
const PRODUCT_MIN_UNITS = 8;
const CONVERSION_DROP_PCT = -10;
const ANOMALY_SIGMA = 2.5;

const count = (value: number): string => Math.round(value).toLocaleString("en-US");
const plural = (value: number, noun: string): string => `${count(value)} ${noun}${Math.round(value) === 1 ? "" : "s"}`;

function movement(pct: number | null): string {
  if (pct === null) return "with no earlier period to compare";
  if (Math.abs(pct) < FLAT_PCT) return "level with the period before";
  return `${pct > 0 ? "up" : "down"} ${Math.abs(pct).toFixed(0)}% on the period before`;
}

function yesterdaySentence({ dashboard, money }: DigestInput): string {
  const { revenue_gross: revenue, orders } = dashboard.metrics;
  if (!revenue || revenue.yesterday === null) return "No revenue figure has arrived for yesterday, so read the rest of this with care.";
  const sales = orders?.yesterday !== null && orders?.yesterday !== undefined ? ` from ${plural(orders.yesterday, "order")}` : "";
  const usual = revenue.baseline === null ? "" : `, against a daily average of ${money(revenue.baseline)} in the week before`;
  return `Yesterday took ${money(revenue.yesterday)}${sales}${usual}.`;
}

function trendSentence({ dashboard, money }: DigestInput): string {
  const { revenue_gross: revenue, orders } = dashboard.metrics;
  if (!revenue) return "There is no revenue history to read yet.";
  const base = `The last ${dashboard.windowDays} days brought in ${money(revenue.total)}, ${movement(revenue.deltaPct)}`;
  const orderMove = orders?.deltaPct ?? null;
  const averageMove = dashboard.averageOrder ? percentChange(dashboard.averageOrder.value, dashboard.averageOrder.previous) : null;
  if (orderMove === null || averageMove === null || Math.abs(revenue.deltaPct ?? 0) < FLAT_PCT) return `${base}.`;
  const cause = Math.abs(orderMove) >= Math.abs(averageMove)
    ? "order count moved more than basket size"
    : "basket size moved more than order count";
  return `${base}; ${cause}.`;
}

/** More prior evidence, more confidence, and never certainty. */
const confidenceFrom = (observations: number): number => Math.min(0.9, Number((observations / (observations + 12)).toFixed(2)));

function propose(dashboard: VentureDashboard): ActionProposal {
  const falling = dashboard.products
    .filter((product) => product.previousUnits >= PRODUCT_MIN_UNITS)
    .map((product) => ({ product, change: percentChange(product.units, product.previousUnits) ?? 0 }))
    .filter(({ change }) => change <= PRODUCT_DROP_PCT)
    .sort((a, b) => (b.product.previousUnits - b.product.units) - (a.product.previousUnits - a.product.units))[0];
  if (falling) {
    const { product, change } = falling;
    return {
      id: `product-drop:${product.sku}`,
      kind: "creative-refresh",
      title: `Rework the ${product.title} page`,
      reasoning: `${product.title} sold ${plural(product.units, "unit")} against ${count(product.previousUnits)} in the period before, a fall of ${Math.abs(change).toFixed(0)}%. Start with the lead photograph and the first two lines, because those are what a visitor sees before deciding to leave.`,
      expectedEffect: { metric: "units", direction: "up", magnitude: `Recovering the earlier rate is worth ${plural(product.previousUnits - product.units, "unit")} per ${dashboard.windowDays} days` },
      toolCalls: [], estimatedCostMicros: 0, reversible: true, requiresApproval: true,
      confidence: confidenceFrom(product.previousUnits),
    };
  }

  const conversionMove = dashboard.conversion ? percentChange(dashboard.conversion.rate, dashboard.conversion.previousRate) : null;
  if (dashboard.conversion && conversionMove !== null && conversionMove <= CONVERSION_DROP_PCT) {
    return {
      id: "conversion-drop",
      kind: "investigate",
      title: "Walk through checkout on a phone",
      reasoning: `${(dashboard.conversion.rate * 100).toFixed(1)}% of sessions ended in an order, down from ${((dashboard.conversion.previousRate ?? 0) * 100).toFixed(1)}%. Traffic is arriving and leaving, which points at the page or the checkout before it points at demand.`,
      expectedEffect: { metric: "conversion_rate", direction: "up", magnitude: "Back to the earlier rate if a fault is found" },
      toolCalls: [], estimatedCostMicros: 0, reversible: true, requiresApproval: false,
      confidence: confidenceFrom((dashboard.metrics.orders?.previousTotal ?? 0) / 4),
    };
  }

  return {
    id: "hold",
    kind: "no-action",
    title: "Leave it alone today",
    reasoning: "No product, conversion or revenue movement is large enough to separate from ordinary daily variation. Changing something now would only make tomorrow harder to read.",
    expectedEffect: { metric: "revenue_gross", direction: "up", magnitude: "None intended" },
    toolCalls: [], estimatedCostMicros: 0, reversible: true, requiresApproval: false, confidence: 0.6,
  };
}

function actionSentence(proposal: ActionProposal): string {
  if (proposal.kind === "no-action") return "Nothing here is far enough from normal to act on.";
  const reason = proposal.id.startsWith("product-drop:") ? "it lost more sales than anything else in the range" : "visits are holding up better than orders";
  return `The one thing worth doing is to ${proposal.title.charAt(0).toLowerCase()}${proposal.title.slice(1)}, because ${reason}.`;
}

function findAnomaly(summary: MetricSummary, stale: boolean): Anomaly | undefined {
  const window = "Yesterday against the 28 days before";
  if (summary.yesterday === null) {
    return {
      metric: summary.key, kind: "data-gap", severity: stale ? "warning" : "info", observed: 0, window,
      interpretation: `${summary.provider} has not reported yesterday. This is a missing reading, not a zero.`,
    };
  }
  const history = [...summary.previousDays, ...summary.days].slice(-29, -1).flatMap(({ value }) => (value === null ? [] : [value]));
  if (history.length < 14) return undefined;
  const mean = history.reduce((total, value) => total + value, 0) / history.length;
  const deviation = Math.sqrt(history.reduce((total, value) => total + (value - mean) ** 2, 0) / history.length);
  if (deviation === 0 || Math.abs(summary.yesterday - mean) / deviation < ANOMALY_SIGMA) return undefined;
  const high = summary.yesterday > mean;
  return {
    metric: summary.key, kind: high ? "spike" : "drop", severity: high ? "info" : "warning",
    observed: summary.yesterday, expected: mean, window,
    interpretation: high ? "Well above the usual daily range." : "Well below the usual daily range.",
  };
}

const HEADLINE: readonly MetricKey[] = ["revenue_gross", "orders", "contribution_margin", "sessions"];

/** Undefined until there is at least one reading: a digest of nothing is an empty state. */
export function buildDigest(input: DigestInput): OperatingDigest | undefined {
  const { dashboard, now } = input;
  const summaries = HEADLINE.flatMap((key) => dashboard.metrics[key] ?? []).filter((summary) => summary.days.some(({ value }) => value !== null));
  if (summaries.length === 0) return undefined;

  const proposal = propose(dashboard);
  const asOf = `${dashboard.yesterday}T23:59:59.999Z`;
  const gaps = summaries.some((summary) => summary.yesterday === null);
  return OperatingDigest.parse({
    ventureId: input.ventureId,
    period: { from: `${summaries[0]?.days[0]?.day ?? dashboard.yesterday}T00:00:00.000Z`, to: asOf },
    narrative: [yesterdaySentence(input), trendSentence(input), actionSentence(proposal)].join(" "),
    readings: summaries.map((summary) => ({
      key: summary.key, value: summary.total, provider: summary.provider, asOf,
      ...(summary.previousTotal === null ? {} : { previousValue: summary.previousTotal }),
      ...(summary.deltaPct === null ? {} : { deltaPct: summary.deltaPct }),
    })),
    anomalies: summaries.flatMap((summary) => findAnomaly(summary, input.staleProviders.includes(summary.provider)) ?? []),
    proposals: [proposal],
    dataHealth: {
      complete: input.staleProviders.length === 0 && !gaps,
      staleProviders: [...input.staleProviders],
      ...(input.oldestSyncAt ? { oldestSyncAt: input.oldestSyncAt } : {}),
    },
    generatedAt: now.toISOString(),
  });
}
