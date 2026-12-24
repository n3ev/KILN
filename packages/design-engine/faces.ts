import type { TypePairing } from "@kiln/contracts";
import { TYPE_PAIRINGS } from "./type-pairings.js";

type Role = "display" | "text";
const TARGET: Record<Role, number> = { display: 600, text: 400 };

/**
 * The weight a brand's face is shown at. Taken from the weights it really has:
 * asking Bebas Neue for 600 makes the browser smear a fake bold.
 */
export function faceWeight(pairing: TypePairing, role: Role): number {
  const target = TARGET[role];
  return [...pairing[role].weights].sort((a, b) => Math.abs(a - target) - Math.abs(b - target) || b - a)[0] ?? target;
}

/** Every family and weight the interface has to be able to draw. */
export function catalogueFaces(): { family: string; weight: number }[] {
  const faces = TYPE_PAIRINGS.flatMap((pairing) =>
    (["display", "text"] as const).map((role) => ({ family: pairing[role].family, weight: faceWeight(pairing, role) })));
  const unique = new Map(faces.map((face) => [`${face.family}|${face.weight}`, face]));
  return [...unique.values()].sort((a, b) => a.family.localeCompare(b.family, "en") || a.weight - b.weight);
}
