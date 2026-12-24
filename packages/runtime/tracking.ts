import { createHash } from "node:crypto";
import type { RunEvent } from "@kiln/contracts";
import { apply } from "./events.js";
import type { OrchestratorDeps, RunContextState } from "./runtime-types.js";

export function runtimeNow(deps: OrchestratorDeps): string {
  return deps.now?.() ?? new Date().toISOString();
}

/** A stable UUID-shaped id for replay-safe phase, task, and candidate ids. */
export function stableRuntimeId(runId: string, ...parts: readonly string[]): string {
  const hex = createHash("sha256").update([runId, ...parts].join("\0")).digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
}

/**
 * The run must stop but nothing failed: it is waiting on a person, or on
 * credits, and will pick up where it left off. Nothing may catch this and carry
 * on, report it to the model, or record it as a failure.
 */
export class RunHalted extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** Someone paused the run while it was working. */
export class RunPausedError extends RunHalted {
  constructor(readonly runId: string) {
    super(`Run ${runId} was paused`);
  }
}

/** Persist first, then mirror that exact transition into the in-memory fold. */
export async function emitTracked(
  deps: OrchestratorDeps,
  run: RunContextState,
  event: RunEvent,
  actor: "agent" | "tool" | "human" | "system",
): Promise<RunContextState> {
  const seq = await deps.emit(event, actor);
  return {
    ...run,
    state: { ...apply(run.state, event, runtimeNow(deps)), lastSeq: seq },
  };
}

export async function refreshAtBoundary(
  deps: OrchestratorDeps,
  run: RunContextState,
): Promise<RunContextState> {
  if (!deps.refreshState) return run;
  const state = await deps.refreshState();
  if (state.status === "paused") throw new RunPausedError(state.runId);
  return { ...run, state };
}
