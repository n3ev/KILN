import type { BillingInterval } from "./types.js";

/** Plans are priced weekly; longer commitments are discounted derivations. */
export function priceForInterval(weeklyCents: number, interval: BillingInterval): number {
  if (interval === "week") return weeklyCents;
  if (interval === "month") return Math.round((weeklyCents * 52 * 0.9) / 12);
  return Math.round(weeklyCents * 52 * 0.8);
}
