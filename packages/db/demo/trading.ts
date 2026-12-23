import type { DemoVenture } from "./types.js";

export interface DemoOrder {
  readonly externalId: string;
  readonly placedAt: string;
  readonly grossCents: number;
  readonly netCents: number;
  readonly customerRef: string;
  readonly items: ReadonlyArray<{ sku: string; quantity: number; grossCents: number }>;
}

export interface DemoDay {
  readonly ts: string;
  readonly orders: number;
  readonly units: number;
  readonly sessions: number;
  readonly grossMicros: number;
  readonly netMicros: number;
  readonly marginMicros: number;
}

const DAY_MS = 86_400_000;
const FEE_RATE = 0.029;
const FEE_FIXED_CENTS = 30;

/** mulberry32: small, seedable, and enough to make ninety days look like trade. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * Ninety complete days ending yesterday. Metrics are summed from the orders,
 * so every figure on the demo dashboard reconciles with every other one.
 */
export function buildTrading(demo: DemoVenture, seed: string, now: Date): { days: DemoDay[]; orders: DemoOrder[] } {
  const next = random([...seed].reduce((hash, letter) => Math.imul(hash ^ letter.charCodeAt(0), 16_777_619), 2_166_136_261));
  const midnight = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
  const orders: DemoOrder[] = [];
  const days: DemoDay[] = [];

  for (let age = 90; age >= 1; age--) {
    const start = midnight - age * DAY_MS;
    const weekday = new Date(start).getUTCDay();
    const rhythm = weekday === 0 ? 1.25 : weekday === 6 ? 1.1 : weekday === 2 ? 0.8 : 1;
    const count = Math.max(1, Math.round((3.4 + (90 - age) * 0.035) * rhythm + (next() - 0.5) * 3.4));
    const recent = age <= 30 ? 1 : 0;
    const weight = demo.items.reduce((total, item) => total + item.demand[recent], 0);
    let gross = 0, net = 0, cost = 0, units = 0;

    for (let index = 0; index < count; index++) {
      let pick = next() * weight;
      const item = demo.items.find((candidate) => (pick -= candidate.demand[recent]) < 0) ?? demo.items[0]!;
      const quantity = item.minutes === undefined && next() > 0.86 ? 2 : 1;
      const grossCents = Math.round(item.price * 100) * quantity;
      const netCents = grossCents - Math.round(grossCents * FEE_RATE) - FEE_FIXED_CENTS;
      gross += grossCents;
      net += netCents;
      units += quantity;
      cost += Math.round(item.cost * 100) * quantity;
      orders.push({
        externalId: `demo-${seed}-${age}-${index}`, placedAt: new Date(start + (8 + next() * 13) * 3_600_000).toISOString(),
        grossCents, netCents, customerRef: `demo-customer-${Math.floor(next() * 420)}`,
        items: [{ sku: item.sku, quantity, grossCents }],
      });
    }
    days.push({
      ts: new Date(start).toISOString(), orders: count, units, sessions: Math.round(count * (36 + next() * 14) + 40),
      grossMicros: gross * 10_000, netMicros: net * 10_000, marginMicros: (net - cost) * 10_000,
    });
  }
  return { days, orders };
}
