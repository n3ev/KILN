import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TYPE_PAIRINGS, catalogueFaces, faceWeight } from "@kiln/design-engine";
import { describe, expect, it } from "vitest";

const styles = join(import.meta.dirname, "../../app/styles");
const css = readFileSync(join(styles, "brand-fonts.css"), "utf8");

describe("brand typefaces", () => {
  it.each(catalogueFaces())("ships $family at $weight", ({ family, weight }) => {
    expect(css).toMatch(new RegExp(`font-family: "${family}"; font-style: normal; font-weight: ${weight};.*U\\+0000-00FF`));
  });

  // One unresolvable url() takes down every page that imports the stylesheet.
  it("points only at files that exist, relative to the stylesheet", () => {
    const urls = [...css.matchAll(/url\("([^"]+)"\)/g)].map((match) => match[1] ?? "");
    expect(urls.length).toBeGreaterThan(50);
    expect(urls.filter((url) => !url.startsWith("../") || !existsSync(join(styles, url)))).toEqual([]);
  });

  it("only asks a face for a weight it has", () => {
    for (const pairing of TYPE_PAIRINGS) {
      expect(pairing.display.weights).toContain(faceWeight(pairing, "display"));
      expect(pairing.text.weights).toContain(faceWeight(pairing, "text"));
    }
  });
});
