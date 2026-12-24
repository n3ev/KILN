import { SlotKey } from "@kiln/contracts";
import { describe, expect, it } from "vitest";
import { emptySlots, inferArchetype, prefill } from "../../app/(app)/intake/brief-draft";
import { SAMPLE_BRIEFS } from "../../app/(app)/intake/copy";

describe("reading the opening sentence", () => {
  it("takes the audience, not the verb after 'to'", () => {
    const slots = prefill("I want to sell incense holders to people who are into slow living.", emptySlots());
    expect(slots.customer).toMatchObject({ value: "people who are into slow living", inferred: true });
    expect(prefill("I want to sell a template system for freelance designers", emptySlots()).customer.value).toBe("freelance designers");
  });

  it("leaves the customer open when the sentence does not name one", () => {
    expect(prefill("I want to run a mobile bike repair service in Leeds.", emptySlots()).customer.status).toBe("unanswered");
  });

  it("never overwrites an answer", () => {
    const slots = emptySlots();
    slots.offer = { status: "answered", value: "Mine", reason: "" };
    expect(prefill("Something else for somebody", slots).offer.value).toBe("Mine");
  });

  it("offers one complete sample for each kind of business", () => {
    const kinds = SAMPLE_BRIEFS.map(({ draft }) => inferArchetype(`${draft.idea} ${draft.slots.offer.value}`));
    expect(kinds).toEqual(["physical", "digital", "service"]);
    for (const { draft } of SAMPLE_BRIEFS) for (const key of SlotKey.options) expect(draft.slots[key].value).not.toBe("");
  });
});
