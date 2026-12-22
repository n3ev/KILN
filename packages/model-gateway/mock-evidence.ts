import { toolEvidence, type Evidence } from "./mock-planner.js";
import type { ChatRequest } from "./types.js";

/**
 * Carries tool results into the mock's artifacts.
 *
 * A live model reads the tool output in its context and builds on it. The mock
 * cannot read, so the fields a tool has a real answer for are copied across
 * here. Everything else is still synthesised.
 */

type Fields = Record<string, unknown>;

/** Matches the month the synthesiser dates everything else in. */
const MOCK_CHECKED_AT = "2026-07-01T00:00:00.000Z";

const isFields = (value: unknown): value is Fields =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const rows = (value: unknown): Fields[] => (Array.isArray(value) ? value.filter(isFields) : []);

const slug = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function brandFields(evidence: Evidence): Fields {
  const out: Fields = {};
  const tokens = evidence["tokens.generate"]?.["tokens"];
  if (isFields(tokens)) out["tokens"] = tokens;

  const logo = evidence["logo.generate"];
  if (logo) out["mark"] = { ...logo, variants: [] };

  const candidates = rows(evidence["name.generate"]?.["candidates"]);
  const chosen = candidates[0];
  if (typeof chosen?.["name"] !== "string" || candidates.length < 3) return out;
  out["chosenName"] = chosen["name"];

  const domains = rows(evidence["domain.check"]?.["results"]);
  const handles = rows(evidence["handle.check"]?.["results"]);
  out["alternatives"] = candidates.slice(1, 3).map((candidate) => {
    const name = String(candidate["name"]);
    const domainPrefix = `${slug(name)}.`;
    const handle = slug(name).replace(/-/g, "");
    return {
      name,
      rationale: candidate["rationale"],
      domains: domains
        .filter((row) => String(row["domain"]).startsWith(domainPrefix))
        .map(({ premium: _premium, ...row }) => ({ ...row, checkedAt: MOCK_CHECKED_AT })),
      handles: handles.filter((row) => row["handle"] === handle),
      trademarkScreen: {
        status: "not-screened",
        advisory: true,
        notes: "Only the chosen name was searched.",
        sources: [],
      },
      pronounceability: 0.8,
      risks: [],
    };
  });
  return out;
}

/** The inputs sit in the request the assistant made, not in the tool's reply. */
function argumentsOf(req: ChatRequest, tool: string): Fields | undefined {
  return req.messages.flatMap((message) => message.toolCalls ?? []).findLast((call) => call.name === tool)?.arguments;
}

function economicsFields(req: ChatRequest, evidence: Evidence): Fields {
  const model = evidence["pnl.model"];
  const inputs = argumentsOf(req, "pnl.model");
  if (!model || !inputs) return {};
  return {
    economics: {
      ...model,
      priceMicros: inputs["priceMicros"],
      cogsMicros: inputs["landedCostMicros"],
      fulfilmentMicros: inputs["fulfilmentMicros"] ?? 0,
      variableAdSpendMicros: inputs["variableAdSpendMicros"] ?? 0,
      fixedMonthlyMicros: inputs["fixedMonthlyMicros"] ?? 0,
    },
  };
}

/** Overlays tool-backed fields onto a synthesised artifact. */
export function applyToolEvidence(req: ChatRequest, candidate: unknown): unknown {
  if (!isFields(candidate)) return candidate;
  const evidence = toolEvidence(req.messages);
  const fields =
    req.context.agentId === "brand-director" ? brandFields(evidence)
    : req.context.agentId === "analyst" ? economicsFields(req, evidence)
    : {};

  const out: Fields = { ...candidate };
  for (const [key, value] of Object.entries(fields)) {
    if (!(key in out)) continue;
    const existing = out[key];
    out[key] = isFields(existing) && isFields(value) ? { ...existing, ...value } : value;
  }
  return out;
}
