"use client";

import type { Checkpoint, RunEventRecord } from "@kiln/contracts";
import { ArtifactCard, StreamText } from "@kiln/ui";
import { CheckpointCard } from "../../../../components/checkpoint-card";
import type { ArtifactView } from "../../../../lib/view-contracts";
import { describeEvent, type EventIndex } from "./event-copy";
import type { TheatreTimelineItem } from "./theatre-state";

const clock = (iso: string) => new Date(iso).toISOString().slice(11, 19);

interface Props {
  item: TheatreTimelineItem;
  index: EventIndex;
  checkpoints: ReadonlyMap<string, Checkpoint>;
  artifacts: ReadonlyMap<string, ArtifactView>;
  onArtifactSelect: (id: string) => void;
  onCheckpointDecided: (id: string, status: "approved" | "rejected") => void;
}

function complianceFindings(error: Record<string, unknown>): string {
  const context = error["context"];
  const findings = typeof context === "object" && context !== null ? (context as Record<string, unknown>)["findings"] : undefined;
  const text = Array.isArray(findings) ? findings.filter((value): value is string => typeof value === "string").join(" ") : "";
  return text || "This business falls into a restricted category and cannot be built by KILN.";
}

function RecordCard({ record, index, children }: { record: RunEventRecord; index: EventIndex; children?: React.ReactNode }) {
  const event = record.payload;
  const copy = describeEvent(event, index);
  const isTool = event.type === "tool.called";
  const outcome = isTool ? index.outcomes.get(event.toolCallId) : undefined;
  return (
    <article className="k-event-card" data-tone={copy.tone}>
      <time dateTime={record.createdAt}>{clock(record.createdAt)}</time>
      <div className="k-event-content">
        {event.type === "artifact.written" ? null : <header><h3 data-code={isTool || undefined}>{copy.title}</h3>{copy.figures ? <span className="k-event-figures">{copy.figures}</span> : null}</header>}
        {copy.body ? <p>{copy.body}</p> : null}
        {children}
        <details className="k-event-record"><summary>{isTool && event.sandboxed ? "Record, simulated call" : "Record"}</summary><pre>{JSON.stringify(outcome ? { called: event, outcome } : event, null, 2)}</pre></details>
      </div>
    </article>
  );
}

export function TheatreEventCard({ item, index, checkpoints, artifacts, onArtifactSelect, onCheckpointDecided }: Props) {
  if (item.kind === "thinking") {
    return (
      <article className="k-event-card" data-tone="agent">
        <time dateTime={item.createdAt}>{clock(item.createdAt)}</time>
        <div className="k-event-content"><header><h3>{index.agents.get(item.taskId) ?? "Agent"} {item.complete ? "thought it through" : "is thinking"}</h3></header><StreamText text={item.text} complete={item.complete} /></div>
      </article>
    );
  }
  const { record } = item;
  const event = record.payload;
  if (event.type === "phase.started") {
    return <h3 className="k-event-phase"><time dateTime={record.createdAt}>{clock(record.createdAt)}</time><span>{event.title}</span></h3>;
  }
  if (event.type === "artifact.written") {
    const artifact = artifacts.get(event.artifactId);
    return <RecordCard record={record} index={index}><ArtifactCard type={event.artifactType} version={event.version} status={artifact?.status ?? "loading"} quality={artifact?.quality} onSelect={() => onArtifactSelect(event.artifactId)} /></RecordCard>;
  }
  if (event.type === "checkpoint.requested") {
    const checkpoint = checkpoints.get(event.checkpointId);
    if (checkpoint?.status === "pending") return <CheckpointCard checkpoint={checkpoint} compact onDecided={(status) => onCheckpointDecided(checkpoint.id, status)} />;
  }
  if (event.type === "run.failed" && event.error["code"] === "COMPLIANCE_BLOCKED") {
    return <RecordCard record={record} index={index}><p>{complianceFindings(event.error)}</p><p>No later build work started. Unused build credits stay on the account.</p><a className="k-text-link" href="/billing?reason=compliance-block">Review billing or ask for a refund</a></RecordCard>;
  }
  return <RecordCard record={record} index={index} />;
}
