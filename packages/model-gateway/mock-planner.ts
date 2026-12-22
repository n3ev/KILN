import { createHash } from "node:crypto";
import type { ChatMessage, ChatRequest, ToolCallRequest } from "./types.js";

/**
 * What the mock model asks its tools for.
 *
 * Without this the offline run never calls a tool, so the product's central
 * claim — agents that act through a permissioned catalogue — goes unexercised
 * by every demo and test, and artifacts are filled with synthetic values where
 * a tool has a real answer.
 *
 * A plan is a list of steps per agent. Later steps read earlier tool output,
 * as a live model would. Calls to tools the request did not offer are dropped,
 * so one plan serves every archetype. Tools that need approval (publish, spend)
 * are left out: the playbook's own gates cover those decisions.
 */

interface PlanContext {
  readonly subject: string;
  readonly archetype: "physical" | "digital" | "service";
  readonly seed: string;
  readonly evidence: Evidence;
}

type PlannedCall = readonly [name: string, args: Record<string, unknown>];
type Step = (ctx: PlanContext) => readonly PlannedCall[];

const units = (value: number): number => Math.round(value * 1_000_000);

/** One plausible unit per archetype, so a service is not costed like a pot. */
const UNIT = {
  physical: { price: 34, cost: 9.4, fulfilment: 4.1, low: 24, high: 42 },
  digital: { price: 49, cost: 0, fulfilment: 0, low: 29, high: 79 },
  service: { price: 65, cost: 14, fulfilment: 0, low: 45, high: 90 },
} as const;

function pricingCall(archetype: PlanContext["archetype"]): PlannedCall {
  const unit = UNIT[archetype];
  return ["pricing.optimise", {
    landedCostMicros: units(unit.cost),
    competitorLowMicros: units(unit.low),
    competitorHighMicros: units(unit.high),
  }];
}

/** Parsed tool results, keyed by tool id; the latest result wins. */
export type Evidence = Readonly<Record<string, Record<string, unknown>>>;

export function toolEvidence(messages: readonly ChatMessage[]): Evidence {
  const found: Record<string, Record<string, unknown>> = {};
  for (const message of messages) {
    if (message.role !== "tool" || !message.name) continue;
    try {
      const value: unknown = JSON.parse(message.content);
      if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
      if ("error" in value) continue;
      found[message.name] = value as Record<string, unknown>;
    } catch {
      // A non-JSON tool result carries nothing the mock can reuse.
    }
  }
  return found;
}

function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => item !== null && typeof item === "object")
    : [];
}

function names(evidence: Evidence): string[] {
  return list(evidence["name.generate"]?.["candidates"])
    .map((candidate) => candidate["name"])
    .filter((name): name is string => typeof name === "string");
}

const handleOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, "");

interface TokenView {
  readonly typePairing?: { readonly display?: { readonly family?: string } };
  readonly palette?: { readonly roles?: { readonly text?: string } };
}

function tokensOf(evidence: Evidence): TokenView {
  return (evidence["tokens.generate"]?.["tokens"] ?? {}) as TokenView;
}

const PLANS: Readonly<Record<string, readonly Step[]>> = {
  analyst: [
    ({ subject }) => [
      ["web.search", { query: subject, limit: 5 }],
      ["keyword.expand", { seed: subject, limit: 12 }],
      ["trend.lookup", { term: subject }],
      ["marketplace.scan", { marketplace: "etsy", category: subject }],
      ["review.mine", { subject, limit: 40 }],
    ],
    ({ archetype }) => {
      const unit = UNIT[archetype];
      return [["pnl.model", {
        priceMicros: units(unit.price), landedCostMicros: units(unit.cost),
        fulfilmentMicros: units(unit.fulfilment), fixedMonthlyMicros: units(480),
      }]];
    },
  ],
  strategist: [
    ({ subject, archetype }) => [
      ["review.mine", { subject, limit: 40 }],
      pricingCall(archetype),
    ],
  ],
  "brand-director": [
    ({ subject, archetype, seed }) => [
      ["name.generate", { context: `Names for: ${subject}`, count: 6 }],
      ["tokens.generate", { seed, archetype }],
    ],
    ({ evidence }) => {
      const candidates = names(evidence).slice(0, 3);
      const chosen = candidates[0];
      if (!chosen) return [];
      const tokens = tokensOf(evidence);
      const fontFamily = tokens.typePairing?.display?.family;
      const colour = tokens.palette?.roles?.text;
      return [
        ["domain.check", { names: candidates }],
        ["handle.check", { handles: candidates.map(handleOf) }],
        ["trademark.preliminaryScreen", { name: chosen }],
        ...(fontFamily && colour ? [["logo.generate", { name: chosen, fontFamily, colour }] as const] : []),
      ];
    },
  ],
  "product-architect": [
    ({ subject, archetype }) => [
      ["marketplace.scan", { marketplace: "etsy", category: subject }],
      pricingCall(archetype),
    ],
  ],
  "supply-officer": [
    ({ subject }) => [["supplier.search", { productDescription: subject, shipTo: "GB", limit: 5 }]],
    ({ subject, evidence }) => {
      const supplier = list(evidence["supplier.search"]?.["suppliers"])[0]?.["name"];
      return [
        ...(typeof supplier === "string"
          ? [["supplier.quote", { supplierName: supplier, sku: "CORE-01", specification: subject }] as const]
          : []),
        ["landedCost.model", { sku: "CORE-01", quantity: 200, unitCostMicros: units(6.2), originCountry: "PT", destinationCountry: "GB", unitWeightGrams: 640 }],
        ["moq.evaluate", {
          moq: 200, unitCostMicros: units(6.2), landedUnitCostMicros: units(9.4), sellingPriceMicros: units(34),
          availableCapitalMicros: units(4_000), expectedUnitsFirst90Days: 180,
        }],
      ];
    },
  ],
  "content-studio": [
    ({ subject }) => [
      ["faq.derive", { objections: ["Will it arrive in one piece?", "Can I return it?", "How long does delivery take?"], productContext: subject }],
      ["image.generate", { brief: `Primary view: ${subject}`, styleBrief: "Window light, plain backdrop, no props" }],
    ],
  ],
  "growth-engineer": [
    ({ subject }) => [
      ["keyword.expand", { seed: subject, limit: 12 }],
      ["serp.analyse", { query: subject }],
      ["event.defineSchema", { events: [{ name: "purchase", firesWhen: "An order is confirmed", properties: ["value", "currency"] }] }],
      ["funnel.define", { name: "First purchase", steps: ["landing", "offer", "checkout", "purchase"] }],
    ],
  ],
  "compliance-officer": [
    ({ subject, archetype }) => [
      ["jurisdiction.checklist", { sellsTo: ["GB"], operatesFrom: "GB", archetype }],
      ["claims.review", { text: subject, location: "homepage", jurisdictions: ["GB"] }],
    ],
  ],
  "storefront-engineer": [
    ({ subject }) => [
      ["shopify.store.provision", { name: "Sandbox storefront", countryCode: "GB", currency: "GBP" }],
      ["shopify.tax.configure", { mode: "automatic", pricesIncludeTax: true }],
      ["shopify.page.upsert", { handle: "about", title: "About", bodyHtml: `<p>${escapeHtml(subject)}</p>` }],
      ["shopify.navigation.set", { handle: "main-menu", title: "Main menu", items: [{ label: "Shop", path: "/shop" }, { label: "About", path: "/about" }] }],
      ["stripe.product.upsert", { lookupKey: "core-offer", name: "Core offer", description: subject }],
      ["stripe.taxSettings.configure", { automaticTax: true }],
      ["booking.provision", { businessName: "Sandbox bookings", timezone: "Europe/London" }],
    ],
  ],
  operator: [() => [["metrics.sync", { provider: "analytics", windowDays: 7 }]]],
};

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Reads the two brief facts `composePrompt` states in every system prompt. */
function briefFrom(messages: readonly ChatMessage[]): Pick<PlanContext, "subject" | "archetype"> {
  const system = messages.find((message) => message.role === "system")?.content ?? "";
  const words = /The customer's own words: "([^\n]+)"/.exec(system)?.[1];
  const archetype = /^Archetype: (physical|digital|service)$/m.exec(system)?.[1];
  return {
    subject: (words ?? "the customer's offer").slice(0, 180),
    archetype: (archetype ?? "physical") as PlanContext["archetype"],
  };
}

/** The next batch of tool calls, or none when the plan is finished. */
export function planToolCalls(req: ChatRequest): ToolCallRequest[] {
  const offered = new Set((req.tools ?? []).map((tool) => tool.name));
  const plan = PLANS[req.context.agentId];
  if (!plan || offered.size === 0) return [];

  const completedSteps = req.messages.filter(
    (message) => message.role === "assistant" && (message.toolCalls?.length ?? 0) > 0,
  ).length;
  const step = plan[completedSteps];
  if (!step) return [];

  const planned = step({
    ...briefFrom(req.messages),
    // Per run, not per task: a repaired draft must not get a different brand.
    seed: `${req.context.seed}:${req.context.agentId}`,
    evidence: toolEvidence(req.messages),
  });
  return planned
    .filter(([name]) => offered.has(name))
    .map(([name, args], index) => ({
      id: callId(req, completedSteps, index, name),
      name,
      arguments: args,
    }));
}

function callId(req: ChatRequest, step: number, index: number, name: string): string {
  const { runId = "", taskId = "", taskKind } = req.context;
  const digest = createHash("sha256").update([runId, taskId, taskKind, step, index, name].join("\n")).digest("hex");
  return `call_${digest.slice(0, 20)}`;
}
