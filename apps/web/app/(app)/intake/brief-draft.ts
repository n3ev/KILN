import { SlotKey, type SlotKey as SlotKeyValue } from "@kiln/contracts";
import { z } from "zod";

const SlotDraft = z.object({
  status: z.enum(["unanswered", "answered", "deferred"]), value: z.string(), reason: z.string(), inferred: z.boolean().optional(),
});
export type SlotDraft = z.infer<typeof SlotDraft>;
export type Slots = Record<SlotKeyValue, SlotDraft>;

export const LAST_STEP = SlotKey.options.length + 1;

const Draft = z.object({
  idea: z.string(), step: z.number().int().min(0).max(LAST_STEP),
  slots: z.record(SlotKey, SlotDraft).transform((slots) => ({ ...emptySlots(), ...slots })),
});
export type Draft = { idea: string; step: number; slots: Slots };

export function emptySlots(): Slots {
  return Object.fromEntries(SlotKey.options.map((key) => [key, { status: "unanswered", value: "", reason: "" }])) as Slots;
}
export const emptyDraft = (): Draft => ({ idea: "", step: 0, slots: emptySlots() });

/** Twelve considered answers are worth more than a refresh. Kept in this browser until the build starts. */
const KEY = "kiln.intake.draft";

export function loadDraft(): Draft | undefined {
  try {
    const parsed = Draft.safeParse(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    return parsed.success ? parsed.data : undefined;
  } catch { return undefined; }
}
export function saveDraft(draft: Draft): void {
  try { localStorage.setItem(KEY, JSON.stringify(draft)); } catch { /* private browsing: the draft lasts as long as the tab */ }
}
export function clearDraft(): void {
  try { localStorage.removeItem(KEY); } catch { /* nothing was stored */ }
}

export type Archetype = "physical" | "digital" | "service";
export function inferArchetype(text: string): Archetype {
  const value = text.toLowerCase();
  if (/service|repair|consult|mobile|appointment|booking/.test(value)) return "service";
  if (/template|course|download|notion|ebook|software|digital/.test(value)) return "digital";
  return "physical";
}

/** Fills only what the sentence already says, and marks it so the customer checks it. */
export function prefill(idea: string, slots: Slots): Slots {
  const next = { ...slots };
  if (next.offer.status === "unanswered") next.offer = { status: "answered", value: idea.trim(), reason: "", inferred: true };
  const audience = idea.match(/(?:for|to)\s+(?!run|sell|make|start|open)(.+?)(?:\.|$)/i)?.[1];
  if (audience && next.customer.status === "unanswered") next.customer = { status: "answered", value: audience, reason: "", inferred: true };
  return next;
}
