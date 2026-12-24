import { RunEvent, type RunEventRecord } from "@kiln/contracts";
import { describe, expect, it } from "vitest";
import { describeEvent, indexEvents, isRoutine, keyInputs } from "./event-copy";

const id = "11111111-1111-4111-8111-111111111111";
const record = (payload: unknown, seq = 0): RunEventRecord => ({ id, runId: id, seq, actor: "system", createdAt: "2026-08-01T10:00:00.000Z", payload: RunEvent.parse(payload) }) as RunEventRecord;
const copy = (payload: unknown, others: unknown[] = []) => {
  const target = record(payload);
  return describeEvent(target.payload, indexEvents([...others.map((other, index) => record(other, index + 1)), target]));
};
const called = { type: "tool.called", toolCallId: "call-1", toolId: "domain.check", sandboxed: true, input: { query: "emberandash", runId: id, tlds: [".com"] } };

describe("run event copy", () => {
  it("shows a tool call as running until its outcome arrives", () => {
    expect(copy(called).figures).toBe("Running");
    expect(copy(called, [{ type: "tool.succeeded", toolCallId: "call-1", latencyMs: 420, costMicros: 20_000 }]).figures).toContain("$0.02");
    expect(copy(called, [{ type: "tool.failed", toolCallId: "call-1", error: { message: "Registry timed out." } }])).toMatchObject({ tone: "error", body: "Failed. Registry timed out." });
  });

  it("picks readable inputs and leaves ids and nested values to the record", () => {
    expect(keyInputs(called.input)).toBe("Query: emberandash");
    expect(keyInputs(null)).toBe("");
  });

  it("never prints raw micros or an empty title", () => {
    const events = [
      { type: "spend.authorised", authorisationId: id, ceilingMicros: 18_000_000, purpose: "Register the domain" },
      { type: "budget.settled", category: "external", reservedMicros: 2, actualMicros: 14_000_000, ref: "x" },
      { type: "run.failed", error: {} },
      { type: "quality.evaluated", passed: false, failedGates: ["policy-pages"] },
    ];
    for (const event of events) {
      const result = copy(event);
      expect(result.title).not.toBe("");
      expect(JSON.stringify(result)).not.toMatch(/µ|\d{7}/);
    }
  });

  it("gives each call to the model its own completion when a task is retried", () => {
    const invoked = { type: "agent.invoked", taskId: id, agentId: "strategist", model: "m", provider: "mock" };
    const done = (tokens: number) => ({ type: "agent.completed", taskId: id, promptTokens: tokens, completionTokens: 0, costMicros: 0, latencyMs: 5 });
    const events = [invoked, done(100), invoked, done(200), invoked].map(record);
    const index = indexEvents(events);
    expect([0, 2, 4].map((at) => describeEvent(events[at]!.payload, index).figures?.slice(0, 3))).toEqual(["100", "200", undefined]);
  });

  it("treats external spend as news and internal accounting as routine", () => {
    const settled = (category: string) => RunEvent.parse({ type: "budget.settled", category, reservedMicros: 1, actualMicros: 1, ref: "x" });
    expect(isRoutine(settled("external"))).toBe(false);
    expect(isRoutine(settled("model"))).toBe(true);
    expect(isRoutine(record({ type: "critic.rejected", artifactId: id, cycle: 1, summary: "No." }).payload)).toBe(false);
  });
});
