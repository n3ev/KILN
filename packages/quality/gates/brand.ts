import type { BrandSystem, GateAssertion } from "@kiln/contracts";
import { contrastFailures, unverifiedFonts } from "@kiln/design-engine";

/** Assertions for the `brand-tokens-verified` gate. */
export function brandAssertions(brand: BrandSystem | undefined): GateAssertion[] {
  if (!brand) {
    return [{ assertion: "a brand system with design tokens exists", passed: false, observed: "no brand system" }];
  }
  const fonts = unverifiedFonts(brand.tokens);
  const contrast = contrastFailures(brand.tokens.palette.roles);
  const { display, text } = brand.tokens.typePairing;
  return [
    {
      assertion: "every typeface is in the licensed catalogue under the licence it claims",
      passed: fonts.length === 0,
      observed: fonts.length === 0
        ? `${display.family} and ${text.family} verified`
        : `not verified: ${fonts.map((font) => `${font.family} (${font.licence})`).join(", ")}`,
    },
    {
      assertion: "palette roles meet WCAG AA when measured",
      passed: contrast.length === 0,
      observed: contrast.length === 0
        ? "all pairs measured and passing"
        : contrast
            .map(({ pair, ratio, minimum }) => `${pair} is ${ratio === undefined ? "unreadable" : ratio.toFixed(2)}, needs ${minimum}`)
            .join("; "),
    },
  ];
}
