import type { SlotKey } from "@kiln/contracts";
import type { RefObject } from "react";
import { estimateFor } from "../../../lib/estimates";
import type { Archetype } from "./brief-draft";
import { PLANS, SLOT_NAMES } from "./copy";

export function PlanPreview({ archetype, headingRef, disclosure, onDisclosure, open, onOpen }: {
  archetype: Archetype; headingRef: RefObject<HTMLHeadingElement | null>; disclosure: boolean; onDisclosure: (accepted: boolean) => void;
  open: readonly SlotKey[]; onOpen: (key: SlotKey) => void;
}) {
  const plan = PLANS[archetype];
  const estimate = estimateFor({ archetype });
  return (
    <section className="k-intake-question k-plan-preview">
      <h1 ref={headingRef} tabIndex={-1}>Build plan</h1>
      <p>{plan.label}. Nothing is bought or published until you say so.</p>
      {open.length > 0 ? (
        <p className="k-banner k-banner-warning">Still to answer: {open.map((key, index) => <span key={key}>{index > 0 ? ", " : ""}<button type="button" className="k-link-button" onClick={() => onOpen(key)}>{SLOT_NAMES[key].toLowerCase()}</button></span>)}.</p>
      ) : null}
      <ol className="k-build-manifest">{plan.build.map((item) => <li key={item}>{item}</li>)}</ol>
      <dl className="k-plan-facts">
        <div><dt>Takes</dt><dd>{estimate?.duration ?? "Not known yet"}</dd></div>
        <div><dt>Costs at most</dt><dd>{estimate ? `${estimate.cost} of credits` : "Not known yet"}</dd></div>
        <div><dt>Stops to ask you about</dt><dd>Brand, price, spending, publishing</dd></div>
      </dl>
      <label className="k-disclosure">
        <input type="checkbox" checked={disclosure} onChange={(event) => onDisclosure(event.target.checked)} />
        <span><strong>KILN opens and holds the accounts for you.</strong> That covers the store, domain, payments, email and adverts it sets up. You can export everything at any time, and take the accounts over from the Handover page. The target for that is five working days.</span>
      </label>
    </section>
  );
}
