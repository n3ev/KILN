import { buildDashboard, buildDigest } from "@kiln/mirror";
import { DEMO_CONTENT, REJECTED_NOTES, REJECTION_SUMMARY, buildTrading } from "@kiln/db/demo";
import { generateDesignTokens } from "@kiln/design-engine";
import { formatMicros } from "@kiln/ui/format";

const demo = DEMO_CONTENT["physical-shopify"];
/** Fixed, so the public page shows the same example to everyone and to every test. */
const AS_OF = new Date("2026-08-01T10:00:00.000Z");
const micros = (amount: number): number => Math.round(amount * 1_000_000);

function trading() {
  const { days, orders } = buildTrading(demo, "physical-shopify", AS_OF);
  const point = (metricKey: string, currency: string | null, read: (day: (typeof days)[number]) => number) =>
    days.map((day) => ({ provider: "shopify", metricKey, ts: day.ts, value: read(day), currency }));
  const dashboard = buildDashboard({
    now: AS_OF, titles: new Map(demo.items.map((item) => [item.sku, item.title])),
    points: [...point("revenue_gross", demo.currency, (day) => day.grossMicros), ...point("orders", null, (day) => day.orders), ...point("contribution_margin", demo.currency, (day) => day.marginMicros)],
    orders: orders.map((order) => ({ placedAt: order.placedAt, status: "paid", customerRef: order.customerRef, items: order.items })),
  });
  const digest = buildDigest({
    ventureId: "00000000-0000-4000-8000-000000000001", dashboard, now: AS_OF, staleProviders: [],
    money: (value) => formatMicros(value, demo.currency),
  });
  return { narrative: digest?.narrative ?? "", proposal: digest?.proposals[0]?.title ?? "" };
}

/** The Ember & Ash demonstration, as shown on the public page. It is the same content the demo account is seeded with. */
export const demoBuild = {
  name: "Ember & Ash",
  oneLiner: "I want to sell handmade ceramic incense holders to people who value slow rituals.",
  strategy: { positioning: demo.strategy.positioning, tradeoff: demo.strategy.tradeoff, abandonIf: demo.strategy.abandonIf },
  voice: { writes: demo.brand.writes, neverWrites: demo.brand.neverWrites },
  tokens: generateDesignTokens({ seed: "demo:Ember & Ash", ...demo.brand.tokens }),
  rejection: { draft: REJECTED_NOTES, summary: REJECTION_SUMMARY, rewrite: demo.merchandisingNotes },
  products: demo.items.map((item) => ({
    title: item.title, short: item.short, description: item.description, facts: item.facts,
    price: formatMicros(micros(item.price), demo.currency), marginPct: Math.round((1 - item.cost / item.price) * 100),
  })),
  operating: trading(),
};
