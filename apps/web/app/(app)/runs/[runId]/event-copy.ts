import type { RunEvent, RunEventRecord } from "@kiln/contracts";
import { formatCount, formatDuration, formatMicros } from "@kiln/ui/format";
import { sentenceCase } from "../../../../lib/labels";

export type EventTone = "agent" | "tool" | "human" | "artifact" | "critic-pass" | "critic-reject" | "spend" | "checkpoint" | "error" | "system";
export interface EventCopy { readonly tone: EventTone; readonly title: string; readonly body?: string; readonly figures?: string }

/** A real but tiny cost must not read as free. */
const cost = (micros: number): string => (micros > 0 && micros < 5_000 ? "under $0.01" : formatMicros(micros));

/** Facts one event needs from others, folded once per render instead of searched per card. */
export interface EventIndex {
  readonly outcomes: ReadonlyMap<string, Extract<RunEvent, { type: "tool.succeeded" | "tool.failed" }>>;
  /** Keyed by the invocation itself: a repaired task calls the model more than once under one task id. */
  readonly completions: ReadonlyMap<RunEvent, Extract<RunEvent, { type: "agent.completed" }>>;
  readonly directives: ReadonlyMap<string, string>;
  readonly phases: ReadonlyMap<string, string>;
  readonly agents: ReadonlyMap<string, string>;
}

export function indexEvents(events: readonly RunEventRecord[]): EventIndex {
  const outcomes: Map<string, Extract<RunEvent, { type: "tool.succeeded" | "tool.failed" }>> = new Map();
  const waiting = new Map<string, RunEvent[]>();
  const completions = new Map<RunEvent, Extract<RunEvent, { type: "agent.completed" }>>();
  const directives = new Map<string, string>();
  const phases = new Map<string, string>();
  const agents = new Map<string, string>();
  for (const { payload: event } of events) {
    if (event.type === "tool.succeeded" || event.type === "tool.failed") outcomes.set(event.toolCallId, event);
    if (event.type === "agent.invoked") waiting.set(event.taskId, [...(waiting.get(event.taskId) ?? []), event]);
    if (event.type === "agent.completed") {
      const invocation = waiting.get(event.taskId)?.shift();
      if (invocation) completions.set(invocation, event);
    }
    if (event.type === "human_directive") directives.set(event.directiveId, event.directive);
    if (event.type === "phase.started") { phases.set(event.phaseId, event.title); phases.set(event.key, event.title); }
    if (event.type === "task.started" || event.type === "agent.invoked") agents.set(event.taskId, sentenceCase(event.agentId));
  }
  return { outcomes, completions, directives, phases, agents };
}

/**
 * Bookkeeping the customer already sees elsewhere: the cost meter carries the
 * budget, the rail carries finished phases, the agent card carries its tokens.
 * Money leaving for a third party is never treated as bookkeeping.
 */
export function isRoutine(event: RunEvent): boolean {
  switch (event.type) {
    case "task.started": case "task.succeeded": case "agent.completed": case "phase.succeeded": case "budget.reserved": case "artifact.superseded": return true;
    case "budget.settled": return event.category !== "external";
    default: return false;
  }
}

export function errorMessage(error: Record<string, unknown>): string {
  const message = error["message"];
  return typeof message === "string" && message.length > 0 ? message : "No reason was recorded. The full record is below.";
}

/** The two or three inputs that say what a call was for. Ids and nested payloads stay in the record. */
export function keyInputs(input: unknown): string {
  if (typeof input !== "object" || input === null) return "";
  return Object.entries(input)
    .filter(([key, value]) => (typeof value === "string" || typeof value === "number") && String(value).length > 0 && !/id$/i.test(key) && !/^\s*[[{]/.test(String(value)))
    .slice(0, 3)
    .map(([key, value]) => { const text = String(value); return `${sentenceCase(key)}: ${text.length > 80 ? `${text.slice(0, 79)}…` : text}`; })
    .join(", ");
}

const phaseName = (index: EventIndex, id: string): string => index.phases.get(id) ?? sentenceCase(id);

export function describeEvent(event: RunEvent, index: EventIndex): EventCopy {
  switch (event.type) {
    case "run.started": return { tone: "system", title: "Build started", body: `${sentenceCase(event.autonomy)} autonomy, with a budget of ${formatMicros(event.budgetMicros)}.` };
    case "run.autonomy_changed": return { tone: "human", title: `Autonomy changed to ${event.to}`, body: `It was ${event.from}. The change applies from the next phase.` };
    case "run.paused": return { tone: "checkpoint", title: "Build paused", body: event.reason };
    case "run.resumed": return { tone: "system", title: "Build resumed" };
    case "run.cancelled": return { tone: "error", title: "Build cancelled", body: event.reason };
    case "run.succeeded": return { tone: "artifact", title: "Build finished" };
    case "run.failed": return { tone: "error", title: "Build stopped", body: errorMessage(event.error) };
    case "phase.started": return { tone: "system", title: event.title };
    case "phase.succeeded": return { tone: "system", title: `Finished: ${phaseName(index, event.phaseId)}` };
    case "phase.skipped": return { tone: "system", title: `Skipped: ${phaseName(index, event.phaseId)}`, body: event.reason };
    case "phase.failed": return { tone: "error", title: `Failed: ${phaseName(index, event.phaseId)}`, body: errorMessage(event.error) };
    case "task.started": return { tone: "agent", title: event.title, ...(event.attempt > 1 ? { body: `Attempt ${event.attempt}.` } : {}) };
    case "task.succeeded": return { tone: "agent", title: "Task finished" };
    case "task.failed": return { tone: "error", title: "A task failed", body: errorMessage(event.error) };
    case "agent.invoked": {
      const done = index.completions.get(event);
      return {
        tone: "agent", title: `${sentenceCase(event.agentId)} ${done ? "finished" : "is working"}`,
        ...(event.provider === "mock" ? { body: "Simulated model. No key is connected." } : { body: `${event.model} on ${event.provider}` }),
        ...(done ? { figures: `${formatCount(done.promptTokens + done.completionTokens)} tokens, ${formatDuration(done.latencyMs)}, ${cost(done.costMicros)}` } : {}),
      };
    }
    case "agent.completed": return { tone: "agent", title: `${index.agents.get(event.taskId) ?? "Agent"} finished`, figures: `${formatCount(event.promptTokens)} tokens in, ${formatCount(event.completionTokens)} out, ${formatDuration(event.latencyMs)}, ${cost(event.costMicros)}` };
    case "agent.token": return { tone: "agent", title: "Agent reasoning", body: event.text };
    case "tool.called": {
      const outcome = index.outcomes.get(event.toolCallId);
      const inputs = keyInputs(event.input);
      const body = outcome?.type === "tool.failed" ? `Failed. ${errorMessage(outcome.error)}` : inputs;
      return {
        tone: outcome?.type === "tool.failed" ? "error" : "tool", title: event.toolId, ...(body ? { body } : {}),
        figures: outcome === undefined ? "Running" : outcome.type === "tool.failed" ? "Failed" : `${formatDuration(outcome.latencyMs)}, ${cost(outcome.costMicros)}`,
      };
    }
    case "tool.succeeded": return { tone: "tool", title: "Tool finished", figures: `${formatDuration(event.latencyMs)}, ${cost(event.costMicros)}` };
    case "tool.failed": return { tone: "error", title: "Tool failed", body: errorMessage(event.error) };
    case "artifact.written": return { tone: "artifact", title: event.version > 1 ? `${sentenceCase(event.artifactType)} rewritten` : `${sentenceCase(event.artifactType)} finished` };
    case "artifact.superseded": return { tone: "artifact", title: "Earlier version replaced" };
    case "critic.rejected": return { tone: "critic-reject", title: event.cycle > 1 ? `Critic sent it back again, round ${event.cycle}` : "Critic sent it back", body: event.summary };
    case "critic.passed": return { tone: "critic-pass", title: event.cycle > 1 ? `Critic passed it on round ${event.cycle}` : "Critic passed it" };
    case "lint.blocked": return { tone: "critic-reject", title: "Copy blocked before review", body: `The writing check found ${event.ruleCount} ${event.ruleCount === 1 ? "problem" : "problems"}. The author is rewriting, round ${event.cycle} of 3.` };
    case "checkpoint.requested": return { tone: "checkpoint", title: event.title, body: "Waiting for a decision." };
    case "checkpoint.decided": return { tone: "human", title: event.status === "auto" ? "Approved automatically" : `Decision: ${event.status}`, ...(event.optionId ? { body: sentenceCase(event.optionId) } : {}) };
    case "spend.authorised": return { tone: "spend", title: "Spend authorised", body: event.purpose, figures: `Up to ${formatMicros(event.ceilingMicros)}` };
    case "budget.reserved": return { tone: "spend", title: `${sentenceCase(event.category)} budget held`, figures: cost(event.micros) };
    case "budget.settled": return { tone: "spend", title: event.category === "external" ? "Money spent" : `${sentenceCase(event.category)} cost settled`, figures: cost(event.actualMicros) };
    case "quality.evaluated": return event.passed
      ? { tone: "critic-pass", title: "Every quality gate passed" }
      : { tone: "critic-reject", title: `${event.failedGates.length} quality ${event.failedGates.length === 1 ? "gate" : "gates"} failed`, body: `${event.failedGates.map(sentenceCase).join(", ")}. The venture cannot open until these pass.` };
    case "quality.overridden": return { tone: "human", title: `Gate overridden: ${sentenceCase(event.gate)}`, body: event.reason };
    case "human_directive": return { tone: "human", title: "You asked for a change", body: event.directive, figures: event.applyAt === "current_phase" ? "For this phase" : "For the next phase" };
    case "human_directive.applied": return { tone: "human", title: "Your change was applied", body: index.directives.get(event.directiveId) ?? "The instruction is in the record.", figures: phaseName(index, event.phaseKey) };
    case "memo.appended": return { tone: "agent", title: "Decision noted", body: event.decision };
    case "provider.degraded": return { tone: "error", title: "Model provider changed", body: `${event.from} stopped answering, so ${event.to} took over. Work made since then is marked degraded. ${event.reason}` };
    case "notice": return { tone: event.level === "error" ? "error" : event.level === "warn" ? "checkpoint" : "system", title: event.level === "info" ? "Note" : "Needs attention", body: event.message };
  }
}
