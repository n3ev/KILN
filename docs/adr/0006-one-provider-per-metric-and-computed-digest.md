# ADR 0006: One provider per metric, and a digest that is computed

- Status: accepted
- Date: 2026-12-23
- Relates to: CLAUDE.md §3.3, §3.4, §13

## Context

The venture dashboard is the weekly product. Three easy choices would have made it wrong while looking right:

1. Shopify and Stripe both report the same sale. Adding their revenue doubles it.
2. A connection that stops reporting leaves missing days. Treated as zero, they look like a collapse. Left in only one half of a ratio, they look like a gain: thirty days of orders over twenty-seven of sessions raises conversion without anything improving.
3. A model asked to describe the numbers can describe numbers that are not there.

## Decision

- Each metric is read from exactly one provider, chosen by a fixed precedence in `packages/mirror/dashboard.ts`. Sessions come from analytics first.
- A day with no reading is `null`, never zero. Ratios divide only across days on which both sides reported.
- "Yesterday" is the last complete UTC day. Today is never shown as a total.
- The digest is written by code in `packages/mirror/digest.ts`: three sentences and at most one proposal, each carrying the readings behind it.
- Design tokens follow the same principle. `packages/runtime/brand-tokens.ts` replaces whatever a model put in a brand's `tokens` with the output of `tokens.generate`, because only the generator checks contrast, gamut and forbidden hues.

## Consequences

- The dashboard works with no model key and cannot invent a figure.
- The digest covers only the movements it has rules for. When the Operator agent takes over the wording, it should receive these readings and be checked against them.
- Days are UTC. A venture trading in another time zone sees its day cut at UTC midnight until ventures carry a time zone.
- A metric that moves from one provider to another mid-window shows only the higher-ranked provider's days.
