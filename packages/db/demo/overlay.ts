import { ARTIFACT_SCHEMAS, type ArtifactType } from "@kiln/contracts";
import { generateDesignTokens } from "@kiln/design-engine";
import type { DemoItem, DemoVenture } from "./types.js";

const micros = (amount: number): number => Math.round(amount * 1_000_000);
/** The demo has no live research behind it, and its evidence fields say so. */
const assumption = (statement: string) => ({
  kind: "assumption" as const, statement, confidence: 0.6,
  rationale: "Written for the demo venture. No live market source was consulted.",
});

function product(item: DemoItem) {
  const roles = ["hero", "detail", "scale"] as const;
  return {
    handle: item.handle, title: item.title, description: item.description, shortDescription: item.short, productType: item.kind,
    variants: [{ sku: item.sku, options: {}, priceMicros: micros(item.price), costMicros: micros(item.cost) }],
    images: item.photographs.map((brief, index) => ({ role: roles[index], brief, aspectRatio: "4:5", altText: brief })),
    specifications: item.facts.map(([label, value]) => ({ label, value })),
    seo: { title: item.title, description: item.short }, status: "active",
  };
}

function catalogue(demo: DemoVenture, generated: Record<string, unknown>) {
  const service = demo.items.some((item) => item.minutes !== undefined);
  return {
    ...generated, currency: demo.currency, collections: [], bundles: [], digitalDeliverables: [],
    products: service ? [] : demo.items.map(product),
    services: service ? demo.items.map((item) => ({
      handle: item.handle, title: item.title, description: item.description, durationMinutes: item.minutes ?? 60,
      priceMicros: micros(item.price), priceModel: "fixed", variableCostMicros: micros(item.cost),
      requiresQuote: false, prerequisites: item.facts.map(([label, value]) => `${label}: ${value}`),
    })) : [],
    heroHandle: demo.items[0]?.handle, merchandisingNotes: demo.merchandisingNotes,
    pricingEvidence: [assumption("Prices sit inside the range the demo assumes for this category.")],
  };
}

function strategy(demo: DemoVenture, generated: Record<string, unknown>) {
  const { strategy: memo } = demo;
  const evidence = [assumption(memo.situation)];
  return {
    ...generated,
    positioningStatement: memo.positioning,
    icp: {
      portrait: memo.portrait, situation: memo.situation, triggerEvent: memo.trigger, currentSolution: memo.currentSolution,
      frustrations: memo.frustrations, buyingCriteria: memo.criteria, whereTheyAre: memo.places, disqualifiers: [], evidence,
    },
    secondaryIcps: [],
    differentiation: { statement: memo.thesis, tradeoffAccepted: memo.tradeoff, substantiation: evidence, defensibility: "weak", defensibilityReasoning: memo.defensibility },
    priceLadder: {
      currency: demo.currency, primaryTierName: demo.items[0]?.title, strategy: "value",
      reasoning: demo.merchandisingNotes,
      tiers: demo.items.map((item, index) => ({
        name: item.title, priceMicros: micros(item.price), currency: demo.currency, includes: item.facts.map(([label, value]) => `${label}: ${value}`),
        excludes: [], forWhom: item.short,
        priceRationale: `Leaves ${Math.round((1 - item.cost / item.price) * 100)}% after direct cost.`, anchorRole: index === 0 ? "core" : "entry",
      })),
    },
    objections: memo.objections.map(([objection, surfacesAt, response]) => ({ objection, surfacesAt, response })),
    category: { competesIn: memo.competesIn },
    ninetyDayThesis: {
      primaryBet: memo.bet, abandonIf: memo.abandonIf,
      successLooksLike: { value: memo.success, sources: [assumption("A target, not a forecast.")] },
      milestones: memo.milestones.map(([week, milestone, measurable]) => ({ week, milestone, measurable })),
    },
  };
}

function brand(demo: DemoVenture, name: string, generated: Record<string, unknown>) {
  const { brand: voice } = demo;
  return {
    ...generated, chosenName: name,
    tokens: generateDesignTokens({ seed: `demo:${name}`, ...voice.tokens }),
    voice: {
      attributes: voice.attributes.map(([attribute, whichMeans]) => ({ attribute, whichMeans })), writes: voice.writes,
      neverWrites: voice.neverWrites, readingLevel: "plain", personPreference: "first-plural", emojiAllowed: false, lexicon: [], bannedWords: [],
    },
    visualDirection: {
      brief: voice.brief, photographyStyle: voice.photography, lighting: voice.lighting, palette: voice.palette,
      composition: voice.composition, avoid: voice.avoid,
    },
  };
}

/** Replaces synthesised content with the written version, for the types that have one. */
export function overlayDemoContent(type: ArtifactType, demo: DemoVenture, name: string, generated: unknown): unknown {
  const base = generated as Record<string, unknown>;
  if (type === "product_catalogue") return ARTIFACT_SCHEMAS.product_catalogue.parse(catalogue(demo, base));
  if (type === "strategy_memo") return ARTIFACT_SCHEMAS.strategy_memo.parse(strategy(demo, base));
  if (type === "brand_system") return ARTIFACT_SCHEMAS.brand_system.parse(brand(demo, name, base));
  return generated;
}
