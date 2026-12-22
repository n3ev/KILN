import type { DesignTokens, FontSpec, Palette } from "@kiln/contracts";
import { wcagContrast } from "culori";
import { TYPE_PAIRINGS } from "./type-pairings.js";

/**
 * Checks a token set against facts rather than against its own claims.
 *
 * Tokens reach a build through a model's structured output, so the licence and
 * the contrast flags inside them are only what the model wrote. Both are
 * recomputed here: a shop must not ship a typeface nobody licensed, or text its
 * customers cannot read, because an artifact said it was fine.
 */

const licenceKey = (font: FontSpec): string => `${font.family}|${font.licence}`;

const KNOWN_FONTS: ReadonlySet<string> = new Set(
  TYPE_PAIRINGS.flatMap((pairing) =>
    [pairing.display, pairing.text, ...(pairing.accent ? [pairing.accent] : [])].map(licenceKey)),
);

/** Fonts whose family and licence do not match an entry in the catalogue. */
export function unverifiedFonts(tokens: DesignTokens): FontSpec[] {
  const { display, text, accent } = tokens.typePairing;
  return [display, text, ...(accent ? [accent] : [])].filter((font) => !KNOWN_FONTS.has(licenceKey(font)));
}

type Role = keyof Palette["roles"];

/** WCAG AA: 4.5 for reading text, 3 for large type and interface marks. */
const REQUIRED_PAIRS: readonly { ink: Role; on: Role; minimum: number }[] = [
  { ink: "text", on: "background", minimum: 4.5 },
  { ink: "text", on: "surface", minimum: 4.5 },
  { ink: "textMuted", on: "background", minimum: 4.5 },
  { ink: "accent", on: "background", minimum: 3 },
  { ink: "accentText", on: "accent", minimum: 4.5 },
];

export interface ContrastFailure {
  readonly pair: string;
  readonly minimum: number;
  /** Undefined when a colour could not be read at all. */
  readonly ratio: number | undefined;
}

export function contrastFailures(roles: Palette["roles"]): ContrastFailure[] {
  return REQUIRED_PAIRS.flatMap(({ ink, on, minimum }) => {
    const ratio = measure(roles[ink], roles[on]);
    return ratio !== undefined && ratio >= minimum ? [] : [{ pair: `${ink} on ${on}`, minimum, ratio }];
  });
}

function measure(ink: string, on: string): number | undefined {
  try {
    const ratio = wcagContrast(ink, on);
    return Number.isFinite(ratio) ? ratio : undefined;
  } catch {
    // culori throws on a string it cannot parse as a colour.
    return undefined;
  }
}
