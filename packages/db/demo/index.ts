import { cogwright } from "./cogwright.js";
import { ember } from "./ember.js";
import { ledger } from "./ledger.js";
import type { DemoVenture } from "./types.js";

export { overlayDemoContent } from "./overlay.js";
export { buildTrading, type DemoDay, type DemoOrder } from "./trading.js";
export type { DemoItem, DemoVenture } from "./types.js";

export const DEMO_CONTENT = {
  "physical-shopify": ember,
  "digital-product": ledger,
  "local-service": cogwright,
} as const satisfies Record<string, DemoVenture>;

/** The first catalogue draft, and what the Critic said when sending it back. */
export const REJECTED_NOTES = "Lead with whichever product has the best photography and give the others equal space below it.";
export const REJECTION_SUMMARY = "Commercial sharpness 2 of 5. The merchandising note gives no reason to prefer one product, so the storefront has no lead. Name the lead product and the buyer question it answers.";
