"use client";

import { formatCount, formatMicros, formatMicrosShort } from "@kiln/ui";
import { useId, useState, type KeyboardEvent, type PointerEvent } from "react";

export interface TrendSeries {
  id: string;
  label: string;
  unit: "money" | "count";
  days: ReadonlyArray<{ day: string; value: number | null }>;
  previousDays: ReadonlyArray<{ day: string; value: number | null }>;
}

const WIDTH = 1000;
const HEIGHT = 220;

const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Rounds up to 1, 2, 2.5 or 5 × 10ⁿ so the gridlines land on numbers people say aloud. */
function niceCeiling(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 2.5, 5, 10].find((step) => step * power >= value) ?? 10) * power;
}

/** Missing days break the line. Joining across them would draw data nobody has. */
function linePath(values: ReadonlyArray<number | null>, max: number): string {
  let pen = false;
  return values.map((value, index) => {
    if (value === null) { pen = false; return ""; }
    const command = `${pen ? "L" : "M"}${(index / Math.max(1, values.length - 1)) * WIDTH} ${HEIGHT - (value / max) * HEIGHT}`;
    pen = true;
    return command;
  }).join("");
}

export function TrendChart({ series, currency }: { series: TrendSeries[]; currency: string | null }) {
  const [activeId, setActiveId] = useState(series[0]?.id);
  const [hover, setHover] = useState<number>();
  const hint = useId();
  const active = series.find(({ id }) => id === activeId) ?? series[0];
  if (!active) return null;

  const format = (value: number | null | undefined) => value === null || value === undefined ? "No reading"
    : active.unit === "money" ? formatMicros(value, currency ?? undefined) : formatCount(value);
  const tick = (value: number) => active.unit === "money" ? formatMicrosShort(value, currency ?? undefined) : formatCount(value);
  const hasPrevious = active.previousDays.some(({ value }) => value !== null);
  const max = niceCeiling(Math.max(...[...active.days, ...active.previousDays].map(({ value }) => value ?? 0)));
  const last = active.days.length - 1;
  const point = hover === undefined ? undefined : active.days[hover];
  const left = hover === undefined ? 0 : (hover / Math.max(1, last)) * 100;

  const onPointer = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(last, Math.round(((event.clientX - box.left) / box.width) * last))));
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") return setHover(undefined);
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setHover((current) => Math.max(0, Math.min(last, (current ?? last + 1) + (event.key === "ArrowLeft" ? -1 : 1))));
  };

  return (
    <div className="k-trend">
      <div className="k-trend-bar">
        <div className="k-segments" role="group" aria-label="Metric">
          {series.map(({ id, label }) => <button key={id} type="button" aria-pressed={id === active.id} onClick={() => setActiveId(id)}>{label}</button>)}
        </div>
        <div className="k-trend-legend">
          <span><i data-line="current" />These 30 days</span>
          {hasPrevious ? <span><i data-line="previous" />30 days before</span> : null}
        </div>
      </div>
      <div className="k-trend-frame">
        <div className="k-trend-axis" aria-hidden="true">{[1, 0.5, 0].map((step) => <span key={step} style={{ top: `${(1 - step) * 100}%` }}>{tick(max * step)}</span>)}</div>
        <div className="k-trend-plot" role="group" tabIndex={0} aria-label={`${active.label} by day`} aria-describedby={hint} onPointerMove={onPointer} onPointerDown={onPointer} onPointerLeave={() => setHover(undefined)} onKeyDown={onKey} onBlur={() => setHover(undefined)}>
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
            {[0, 0.5, 1].map((step) => <line key={step} className="k-trend-grid" x1="0" x2={WIDTH} y1={HEIGHT * step} y2={HEIGHT * step} />)}
            {hasPrevious ? <path className="k-trend-previous" d={linePath(active.previousDays.map(({ value }) => value), max)} /> : null}
            <path className="k-trend-current" d={linePath(active.days.map(({ value }) => value), max)} />
          </svg>
          {point ? <>
            <span className="k-trend-cursor" style={{ left: `${left}%` }} />
            {point.value !== null ? <span className="k-trend-dot" style={{ left: `${left}%`, top: `${(1 - point.value / max) * 100}%` }} /> : null}
            <div className="k-trend-tip" role="status" data-side={left > 60 ? "left" : "right"} style={{ left: `${left}%` }}>
              <strong>{format(point.value)}</strong><span>{dayLabel(point.day)}</span>
              {hasPrevious && hover !== undefined ? <small>{format(active.previousDays[hover]?.value)} on {dayLabel(active.previousDays[hover]?.day ?? point.day)}</small> : null}
            </div>
          </> : null}
        </div>
        <div className="k-trend-days" aria-hidden="true">{[0, Math.round(last / 2), last].map((index) => <span key={index}>{dayLabel(active.days[index]?.day ?? "")}</span>)}</div>
      </div>
      <p id={hint} className="k-visually-hidden">Use the left and right arrow keys to read each day.</p>
      <details className="k-trend-table">
        <summary>Show as a table</summary>
        <div className="k-table-viewport"><table className="k-table">
          <thead><tr><th scope="col">Day</th><th scope="col">{active.label}</th>{hasPrevious ? <th scope="col">30 days before</th> : null}</tr></thead>
          <tbody>{active.days.map((entry, index) => <tr key={entry.day}><td>{dayLabel(entry.day)}</td><td className="k-num">{format(entry.value)}</td>{hasPrevious ? <td className="k-num">{format(active.previousDays[index]?.value)}</td> : null}</tr>)}</tbody>
        </table></div>
      </details>
    </div>
  );
}
