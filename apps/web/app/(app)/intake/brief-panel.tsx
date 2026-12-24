import { SlotKey, type SlotKey as SlotKeyValue } from "@kiln/contracts";
import type { Slots } from "./brief-draft";
import { SLOT_NAMES } from "./copy";

/** The brief as it stands. Every line is also the way back to its question. */
export function BriefPanel({ idea, slots, resolved, activeKey, onOpen }: {
  idea: string; slots: Slots; resolved: number; activeKey?: SlotKeyValue; onOpen: (step: number) => void;
}) {
  return (
    <aside className="k-brief-live" aria-label="Your brief so far">
      <header><h2>Your brief</h2><span className="k-brief-count">{resolved}/{SlotKey.options.length}</span></header>
      <p className="k-brief-idea" data-empty={idea ? undefined : ""}>{idea || "Your sentence goes here, word for word."}</p>
      <ol>
        {SlotKey.options.map((key, index) => {
          const draft = slots[key];
          const text = draft.status === "answered" ? draft.value : draft.status === "deferred" ? `Left open: ${draft.reason || "say why"}` : undefined;
          return (
            <li key={key} data-status={draft.status}>
              <button type="button" disabled={!idea} onClick={() => onOpen(index + 1)} aria-current={key === activeKey ? "step" : undefined} aria-label={`Edit ${SLOT_NAMES[key]}`}>
                <span>{SLOT_NAMES[key]}</span>{text ? <small>{text}</small> : null}
              </button>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
