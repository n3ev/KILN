import { BrandSystem } from "@kiln/contracts";
import { describe, expect, it } from "vitest";
import { createMockProvider } from "../providers/mock.js";
import type { ChatMessage, ChatRequest } from "../types.js";

const TOOLS = ["name.generate", "tokens.generate", "domain.check", "logo.generate"]
  .map((name) => ({ name, description: name, parameters: {} }));

const SYSTEM: ChatMessage = {
  role: "system",
  content: `The customer's own words: "Ceramic incense holders."\nArchetype: physical`,
};

const request = (messages: ChatMessage[], extra: Partial<ChatRequest> = {}): ChatRequest => ({
  messages: [SYSTEM, ...messages],
  selector: { tier: "fast" },
  context: { agentId: "brand-director", taskKind: "brand", seed: "mock-tools" },
  ...extra,
});

const toolResult = (name: string, value: unknown): ChatMessage =>
  ({ role: "tool", name, toolCallId: `call_${name}`, content: JSON.stringify(value) });

const NAMES = {
  candidates: ["Ash Row", "Kilnhand", "Slow Ember"].map((name) => ({ name, rationale: `${name} is short.` })),
};

describe("mock tool use", () => {
  const provider = createMockProvider();

  it("requests only tools it was offered, and the same ones every time", async () => {
    const first = await provider.complete(request([], { tools: TOOLS }));
    const again = await provider.complete(request([], { tools: TOOLS }));
    expect(first.finishReason).toBe("tool-calls");
    expect(first.toolCalls.map((call) => call.name)).toEqual(["name.generate", "tokens.generate"]);
    expect(again.toolCalls).toEqual(first.toolCalls);

    const limited = await provider.complete(request([], { tools: TOOLS.slice(0, 1) }));
    expect(limited.toolCalls.map((call) => call.name)).toEqual(["name.generate"]);
  });

  it("builds the next step on earlier results, then stops", async () => {
    const first = await provider.complete(request([], { tools: TOOLS }));
    const turn: ChatMessage[] = [
      { role: "assistant", content: "", toolCalls: first.toolCalls },
      toolResult("name.generate", NAMES),
    ];
    const second = await provider.complete(request(turn, { tools: TOOLS }));
    expect(second.toolCalls.find((call) => call.name === "domain.check")?.arguments).toEqual({
      names: ["Ash Row", "Kilnhand", "Slow Ember"],
    });

    const third = await provider.complete(request(
      [...turn, { role: "assistant", content: "", toolCalls: second.toolCalls }],
      { tools: TOOLS },
    ));
    expect(third).toMatchObject({ text: "READY", toolCalls: [], finishReason: "stop" });
  });

  it("puts tool results into the artifact, and ignores failed calls", async () => {
    const generate = async (messages: ChatMessage[]) =>
      BrandSystem.parse(JSON.parse((await provider.complete(request(messages, { outputSchema: BrandSystem }))).text));

    const brand = await generate([toolResult("name.generate", NAMES)]);
    expect(brand.chosenName).toBe("Ash Row");
    expect(brand.alternatives.map((item) => item.name)).toEqual(["Kilnhand", "Slow Ember"]);

    const failed = await generate([toolResult("name.generate", { error: "unavailable", ...NAMES })]);
    expect(failed.chosenName).not.toBe("Ash Row");
  });
});
