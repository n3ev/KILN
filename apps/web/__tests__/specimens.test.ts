import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { TYPE_PAIRINGS } from "@kiln/design-engine";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("../app/(app)/runs/[runId]/specimens.css", import.meta.url)), "utf8");

describe("brand specimens", () => {
  it("bundle every typeface the design engine can choose", () => {
    const families = TYPE_PAIRINGS.flatMap((pairing) =>
      [pairing.display, pairing.text, ...(pairing.accent ? [pairing.accent] : [])].map((font) => font.family));
    expect([...new Set(families)].filter((family) => !css.includes(`font-family: "${family}"`))).toEqual([]);
  });
});
