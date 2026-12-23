import type { TokenInput } from "@kiln/design-engine";

/** Hand-written content for the seeded ventures. Input to `overlay.ts`. */
export interface DemoItem {
  readonly sku: string;
  readonly handle: string;
  readonly title: string;
  readonly kind: string;
  readonly price: number;
  readonly cost: number;
  readonly short: string;
  readonly description: string;
  readonly facts: ReadonlyArray<readonly [label: string, value: string]>;
  readonly photographs: readonly [string, string, string];
  /** Relative share of orders in the earlier and the later thirty days. */
  readonly demand: readonly [before: number, now: number];
  readonly minutes?: number;
}

export interface DemoVenture {
  readonly currency: "USD" | "GBP";
  readonly items: readonly DemoItem[];
  readonly merchandisingNotes: string;
  readonly brand: {
    readonly brief: string;
    readonly photography: string;
    readonly lighting: string;
    readonly palette: string;
    /** Steers the design engine, so the generated tokens agree with the written direction. */
    readonly tokens: Pick<TokenInput, "tone" | "layoutArchetype" | "palette">;
    readonly composition: string;
    readonly avoid: readonly string[];
    readonly attributes: ReadonlyArray<readonly [attribute: string, whichMeans: string]>;
    readonly writes: readonly string[];
    readonly neverWrites: readonly string[];
  };
  readonly strategy: {
    readonly positioning: string;
    readonly portrait: string;
    readonly situation: string;
    readonly trigger: string;
    readonly currentSolution: string;
    readonly frustrations: readonly string[];
    readonly criteria: readonly string[];
    readonly places: readonly string[];
    readonly thesis: string;
    readonly tradeoff: string;
    readonly defensibility: string;
    readonly objections: ReadonlyArray<readonly [objection: string, at: "landing" | "product" | "cart" | "checkout", response: string]>;
    readonly competesIn: string;
    readonly bet: string;
    readonly success: string;
    readonly abandonIf: string;
    readonly milestones: ReadonlyArray<readonly [week: number, milestone: string, measurable: string]>;
  };
}
