import { DesignTokens } from "@kiln/contracts";
import type { ChatMessage } from "@kiln/model-gateway";
import type { OrchestratorDeps, RunContextState } from "./runtime-types.js";
import { emitTracked, stableRuntimeId } from "./tracking.js";

const TOOL_ID = "tokens.generate";

/** The last token set the agent itself obtained from the generator, if it did. */
function tokensFromLoop(messages: readonly ChatMessage[]): DesignTokens | undefined {
  for (const message of [...messages].reverse()) {
    if (message.role !== "tool" || message.name !== TOOL_ID) continue;
    let content: unknown;
    try { content = JSON.parse(message.content); } catch { continue; }
    const parsed = DesignTokens.safeParse((content as { tokens?: unknown } | null)?.tokens);
    if (parsed.success) return parsed.data;
  }
  return undefined;
}

/**
 * Design tokens are generated, never written by a model.
 *
 * A model asked to repeat a token set back can alter it, and one that skipped
 * the tool will invent colours that satisfy the schema and nothing else. The
 * generator is what enforces contrast, gamut and the forbidden hues, so its
 * output is the only one that reaches a brand artifact.
 */
export async function withGeneratedTokens(
  deps: OrchestratorDeps,
  initial: RunContextState,
  args: { agentId: string; taskId: string; output: unknown; messages: readonly ChatMessage[] },
): Promise<{ run: RunContextState; output: unknown }> {
  const brand = args.output as { chosenName?: unknown };
  const fromAgent = tokensFromLoop(args.messages);
  if (fromAgent) return { run: initial, output: { ...brand, tokens: fromAgent } };

  const input = { seed: `${initial.state.seed}:${String(brand.chosenName)}`, archetype: initial.archetype };
  const context = deps.toolContext(args.agentId, args.taskId);
  const toolCallId = stableRuntimeId(initial.state.runId, "tool", args.taskId, TOOL_ID);
  let run = await emitTracked(
    deps, initial,
    { type: "tool.called", taskId: args.taskId as never, toolCallId, toolId: TOOL_ID, sandboxed: context.sandbox, input },
    "agent",
  );
  const startedAt = performance.now();
  try {
    const result = (await deps.callTool(TOOL_ID, input, context)) as { tokens?: unknown };
    const tokens = DesignTokens.parse(result.tokens);
    run = await emitTracked(
      deps, run,
      { type: "tool.succeeded", toolCallId, latencyMs: Math.max(0, Math.round(performance.now() - startedAt)), costMicros: 0 },
      "tool",
    );
    return { run, output: { ...brand, tokens } };
  } catch (error) {
    await emitTracked(
      deps, run,
      { type: "tool.failed", toolCallId, error: { message: error instanceof Error ? error.message : String(error) } },
      "tool",
    );
    throw error;
  }
}
