"use client";

import { SLOT_QUESTIONS, SlotKey, type SlotKey as SlotKeyValue } from "@kiln/contracts";
import { Button, Field, Textarea } from "@kiln/ui";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { z } from "zod";
import { clearDraft, emptyDraft, inferArchetype, LAST_STEP, loadDraft, prefill, saveDraft, type SlotDraft } from "./brief-draft";
import { BriefPanel } from "./brief-panel";
import { EXAMPLE_ANSWERS, SAMPLE_BRIEFS } from "./copy";
import { PlanPreview } from "./plan-preview";

const TOTAL = SlotKey.options.length;

export function IntakeWizard() {
  const router = useRouter();
  const [draft, setDraft] = useState(emptyDraft);
  const [restored, setRestored] = useState(false);
  const [disclosure, setDisclosure] = useState(false);
  const [submitState, setSubmitState] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [submitError, setSubmitError] = useState("");
  const idempotencyKey = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { idea, slots, step } = draft;

  useEffect(() => {
    const saved = loadDraft();
    // Typing can beat hydration; what is on screen wins over what was stored.
    if (saved?.idea) { setDraft((current) => (current.idea ? current : saved)); setRestored(true); }
  }, []);
  useEffect(() => { if (idea && submitState !== "done") saveDraft(draft); }, [draft, idea, submitState]);

  const activeKey = step >= 1 && step <= TOTAL ? SlotKey.options[step - 1] : undefined;
  const active = activeKey ? slots[activeKey] : undefined;
  const resolved = SlotKey.options.filter((key) => slots[key].status !== "unanswered").length;
  const archetype = inferArchetype(`${idea} ${slots.offer.value}`);
  const canContinue = step === 0 ? idea.trim().length >= 8
    : !active || (active.status === "answered" ? active.value.trim() !== "" : active.status === "deferred" && active.reason.trim() !== "");

  const goTo = (target: number) => {
    setDraft((current) => ({ ...current, step: Math.max(0, Math.min(LAST_STEP, target)) }));
    // The question replaces itself in place, so say so to anyone not watching the pixels.
    requestAnimationFrame(() => heading.current?.focus());
  };
  const updateSlot = (key: SlotKeyValue, patch: Partial<SlotDraft>) => {
    setDraft((current) => ({ ...current, slots: { ...current.slots, [key]: { ...current.slots[key], ...patch } } }));
  };
  const next = () => {
    if (!canContinue) return;
    if (step === 0) setDraft((current) => ({ ...current, slots: prefill(current.idea, current.slots) }));
    goTo(step + 1);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); next(); }
  };
  const startAgain = () => { clearDraft(); setDraft(emptyDraft()); setDisclosure(false); setRestored(false); };

  const submit = async () => {
    if (!disclosure || resolved !== TOTAL) return;
    setSubmitState("saving");
    setSubmitError("");
    try {
      idempotencyKey.current ??= crypto.randomUUID();
      const response = await fetch("/api/intake", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idempotencyKey: idempotencyKey.current, oneLiner: idea.trim(), slots, archetype, ownershipDisclosureAccepted: disclosure }),
      });
      const body = await response.json().catch(() => null) as unknown;
      if (!response.ok) {
        const failure = z.object({ error: z.string() }).safeParse(body);
        throw new Error(failure.success ? failure.data.error : "The build could not be started. Your answers are still here, so try again.");
      }
      const receipt = z.object({ runId: z.string().uuid(), url: z.string().regex(/^\/runs\/[0-9a-f-]{36}$/) }).parse(body);
      setSubmitState("done");
      clearDraft();
      router.push(receipt.url);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "The build could not be started. Your answers are still here, so try again.");
      setSubmitState("error");
    }
  };

  return (
    <div className="k-intake-layout">
      <div className="k-intake-conversation" onKeyDown={onKeyDown}>
        {step === 0 ? (
          <section className="k-intake-question">
            <h1 ref={heading} tabIndex={-1}>What business do you want to exist?</h1>
            <p>One sentence is enough. Twelve short questions follow, and then you see the plan before anything starts.</p>
            <Field label="The business idea" htmlFor="idea">
              <Textarea id="idea" rows={3} value={idea} onChange={(event) => setDraft((current) => ({ ...current, idea: event.target.value }))} placeholder="I want to run a mobile bike repair service in Leeds for commuters who cannot lose a Saturday to a shop." />
            </Field>
          </section>
        ) : activeKey && active ? (
          <section className="k-intake-question k-intake-answer">
            <p className="k-intake-step">Question {step} of {TOTAL}</p>
            <h1 ref={heading} tabIndex={-1}>{SLOT_QUESTIONS[activeKey]}</h1>
            {active.inferred ? <p className="k-intake-inferred">Taken from your sentence. Check it says what you mean.</p> : null}
            {active.status === "deferred" ? (
              <Field label="Why can this wait?" htmlFor={`defer-${activeKey}`} hint="KILN treats it as an assumption and raises it again at the first decision it affects.">
                <Textarea id={`defer-${activeKey}`} rows={3} value={active.reason} onChange={(event) => updateSlot(activeKey, { reason: event.target.value })} />
              </Field>
            ) : (
              <Field label="Your answer" htmlFor={`slot-${activeKey}`}>
                <Textarea id={`slot-${activeKey}`} rows={3} value={active.value} onChange={(event) => updateSlot(activeKey, { status: event.target.value.trim() ? "answered" : "unanswered", value: event.target.value, inferred: false })} placeholder={EXAMPLE_ANSWERS[activeKey]} />
              </Field>
            )}
          </section>
        ) : (
          <PlanPreview archetype={archetype} headingRef={heading} disclosure={disclosure} onDisclosure={setDisclosure} open={SlotKey.options.filter((key) => slots[key].status === "unanswered")} onOpen={(key) => goTo(SlotKey.options.indexOf(key) + 1)} />
        )}

        <div className="k-intake-actions">
          {step < LAST_STEP
            ? <Button variant="primary" disabled={!canContinue} onClick={next}>Continue</Button>
            : <Button variant="primary" disabled={!disclosure || resolved !== TOTAL || submitState === "saving" || submitState === "done"} onClick={() => void submit()}>{submitState === "saving" ? "Starting…" : submitState === "done" ? "Started" : "Start guided build"}</Button>}
          {step > 0 ? <Button variant="ghost" disabled={submitState === "saving"} onClick={() => goTo(step - 1)}>Back</Button> : null}
          {activeKey && active ? (
            <Button variant="ghost" onClick={() => updateSlot(activeKey, active.status === "deferred" ? { status: active.value ? "answered" : "unanswered", reason: "" } : { status: "deferred", reason: "", inferred: false })}>
              {active.status === "deferred" ? "Answer it now" : "Leave it open"}
            </Button>
          ) : null}
          {step < LAST_STEP ? <span className="k-intake-keys"><kbd>Ctrl</kbd> <kbd>Enter</kbd> to continue</span> : null}
          {submitState === "error" ? <span role="alert" className="k-decision-stop">{submitError}</span> : null}
        </div>

        {step === 0 ? (
          <div className="k-intake-samples">
            {restored ? <p>This is the brief you started earlier. <button type="button" onClick={startAgain}>Start again</button></p> : null}
            <p>Or look at a finished brief first:</p>
            <ul>{SAMPLE_BRIEFS.map((item) => <li key={item.name}><button type="button" onClick={() => { setDraft(item.draft); requestAnimationFrame(() => heading.current?.focus()); }}>{item.name}</button></li>)}</ul>
          </div>
        ) : null}
      </div>
      <BriefPanel idea={idea} slots={slots} resolved={resolved} activeKey={activeKey} onOpen={goTo} />
    </div>
  );
}
