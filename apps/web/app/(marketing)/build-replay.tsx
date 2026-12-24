"use client";

import { Button } from "@kiln/ui";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface ReplayStep { readonly id: string; readonly title: string; readonly by: string; readonly view: ReactNode }

const STEP_MS = 4_200;

/** Plays only when asked. A page that moves before anyone touches it is asking to be ignored. */
export function BuildReplay({ steps }: { steps: readonly ReplayStep[] }) {
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const last = steps.length - 1;

  useEffect(() => {
    if (!playing) return;
    if (current >= last) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setCurrent((index) => Math.min(last, index + 1)), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [current, last, playing]);

  useEffect(() => {
    if (current > 0) tabs.current[current]?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [current]);

  const choose = (index: number) => { setPlaying(false); setCurrent(index); };
  const onKeyDown = (event: KeyboardEvent) => {
    const next = { ArrowDown: current + 1, ArrowRight: current + 1, ArrowUp: current - 1, ArrowLeft: current - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = Math.max(0, Math.min(last, next));
    choose(target);
    tabs.current[target]?.focus();
  };
  const step = steps[current];
  if (!step) return null;

  return (
    <div className="k-replay">
      <div className="k-replay-rail">
        <div role="tablist" aria-label="Steps of the build" aria-orientation="vertical" onKeyDown={onKeyDown}>
          {steps.map((item, index) => (
            <button key={item.id} ref={(node) => { tabs.current[index] = node; }} type="button" role="tab" id={`replay-tab-${item.id}`} aria-controls="replay-stage" aria-selected={index === current} tabIndex={index === current ? 0 : -1} data-done={index < current || undefined} onClick={() => choose(index)}>
              <strong>{item.title}</strong><small>{item.by}</small>
            </button>
          ))}
        </div>
        <Button onClick={() => { if (current >= last) setCurrent(0); setPlaying((on) => !on); }}>{playing ? "Pause" : current >= last ? "Play again" : "Play the build"}</Button>
      </div>
      <div className="k-replay-stage" id="replay-stage" role="tabpanel" aria-labelledby={`replay-tab-${step.id}`} tabIndex={0}>{step.view}</div>
    </div>
  );
}
