import { describe, expect, it } from "vitest";
import { diffArtifacts } from "../artifact-diff";

describe("artifact diff", () => {
  it("finds nothing between equal content", () => {
    expect(diffArtifacts({ a: [1, { b: "x" }] }, { a: [1, { b: "x" }] })).toEqual([]);
  });

  it("addresses the leaf that changed", () => {
    expect(diffArtifacts({ voice: { tone: "warm" } }, { voice: { tone: "dry" } })).toEqual([{ path: "voice / tone", before: "warm", after: "dry" }]);
  });

  it("does not report every later item when one is inserted", () => {
    const before = [{ handle: "ledge", price: 1 }, { handle: "well", price: 2 }];
    const changes = diffArtifacts(before, [{ handle: "pin", price: 3 }, ...before]);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ path: "pin", before: undefined });
  });

  it("reports removal and a change of shape", () => {
    expect(diffArtifacts({ a: 1, b: 2 }, { a: 1 })).toEqual([{ path: "b", before: "2", after: undefined }]);
    expect(diffArtifacts({ a: [1] }, { a: { x: 1 } })).toHaveLength(1);
  });

  it("falls back to position when ids repeat", () => {
    expect(diffArtifacts([{ id: "x", n: 1 }, { id: "x", n: 2 }], [{ id: "x", n: 1 }, { id: "x", n: 3 }])).toEqual([{ path: "2 / n", before: "2", after: "3" }]);
  });
});
