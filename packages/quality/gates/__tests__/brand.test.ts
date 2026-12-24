import { BrandSystem, type DesignTokens } from "@kiln/contracts";
import { generateDesignTokens } from "@kiln/design-engine";
import { describe, expect, it } from "vitest";
import { brandTokensGate } from "../index.js";

function gate(change: (tokens: DesignTokens) => void = () => undefined) {
  const tokens = structuredClone(generateDesignTokens({ seed: "brand-gate" }));
  change(tokens);
  return brandTokensGate({ brand: { tokens } as BrandSystem });
}

describe("brand-tokens-verified", () => {
  it("passes everything the design engine produces", () => {
    for (let i = 0; i < 200; i++) {
      const result = brandTokensGate({ brand: { tokens: generateDesignTokens({ seed: `gate-${i}` }) } as BrandSystem });
      expect(result.passed, JSON.stringify(result.assertions)).toBe(true);
    }
  });

  it("fails closed without a brand system", () => {
    expect(brandTokensGate({}).passed).toBe(false);
  });

  it("rejects a commercial face labelled as an open one", () => {
    const result = gate((tokens) => { tokens.typePairing.display.family = "Sohne"; });
    expect(result.passed).toBe(false);
    expect(result.assertions[0]?.observed).toContain("Sohne (ofl)");
  });

  it("measures contrast instead of trusting the recorded flags", () => {
    const result = gate((tokens) => { tokens.palette.roles.text = tokens.palette.roles.background; });
    expect(result.passed).toBe(false);
    expect(result.assertions[1]?.observed).toContain("text on background is 1.00");
  });

  it("rejects a colour it cannot read", () => {
    expect(gate((tokens) => { tokens.palette.roles.accent = "not a colour"; }).passed).toBe(false);
  });
});
