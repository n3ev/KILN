import { ArtifactType } from "@kiln/contracts";
import { Badge, Button, Empty, Select, formatAge } from "@kiln/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { sentenceCase } from "../../../lib/labels";
import { listLibrary, type LibraryEntry } from "../../../lib/library";
import { listVentures } from "../../../lib/queries";

export const metadata: Metadata = { title: "Artifacts" };

const Filters = z.object({ venture: z.string().uuid().optional().catch(undefined), type: ArtifactType.optional().catch(undefined) });

function byRun(entries: LibraryEntry[]): Array<{ runId: string; name: string; ventureId: string; entries: LibraryEntry[] }> {
  const groups = new Map<string, { runId: string; name: string; ventureId: string; entries: LibraryEntry[] }>();
  for (const entry of entries) {
    const group = groups.get(entry.run_id) ?? { runId: entry.run_id, name: entry.venture_name, ventureId: entry.venture_id, entries: [] };
    group.entries.push(entry);
    groups.set(entry.run_id, group);
  }
  return [...groups.values()];
}

export default async function ArtifactsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filter = Filters.parse(await searchParams);
  const [entries, ventures] = await Promise.all([
    listLibrary({ ...(filter.venture ? { ventureId: filter.venture } : {}), ...(filter.type ? { type: filter.type } : {}) }),
    listVentures(),
  ]);
  const filtered = Boolean(filter.venture ?? filter.type);

  return (
    <>
      <header className="k-page-head">
        <div>
          <h1 className="k-page-title">Artifacts</h1>
          <p className="k-page-lede">Everything KILN has made for you. Nothing is overwritten: a change becomes a new version and the old one stays readable.</p>
        </div>
      </header>
      <form className="k-filters" method="get">
        <Select name="venture" defaultValue={filter.venture ?? ""} aria-label="Venture"><option value="">Every venture</option>{ventures.map((venture) => <option key={venture.id} value={venture.id}>{venture.name}</option>)}</Select>
        <Select name="type" defaultValue={filter.type ?? ""} aria-label="Kind"><option value="">Every kind</option>{ArtifactType.options.map((type) => <option key={type} value={type}>{sentenceCase(type)}</option>)}</Select>
        <Button type="submit">Filter</Button>
        {filtered ? <Button asChild variant="ghost"><Link href="/artifacts">Clear</Link></Button> : null}
      </form>
      {entries.length === 0 ? (
        <Empty title={filtered ? "No artifacts match" : "Nothing made yet"} body={filtered ? "Clear the filter to see everything on this account." : "Start a venture and each finished piece of work is filed here."} />
      ) : byRun(entries).map((group) => (
        <section key={group.runId} className="k-library-group" aria-labelledby={`run-${group.runId}`}>
          <header><h2 id={`run-${group.runId}`}><Link className="k-link" href={`/ventures/${group.ventureId}`}>{group.name}</Link></h2><Link className="k-text-link" href={`/runs/${group.runId}`}>Watch this build</Link></header>
          <ul>
            {group.entries.map((entry) => (
              <li key={entry.id}>
                <Link href={`/artifacts/${entry.id}`}>
                  <strong>{sentenceCase(entry.type)}</strong>
                  <span className="k-library-meta">Version {entry.version}, {formatAge(entry.created_at)}</span>
                  <span className="k-library-flags">
                    {entry.degraded ? <Badge tone="warning">degraded</Badge> : null}
                    {entry.overridden ? <Badge tone="critical">overridden</Badge> : null}
                    {entry.critic_score !== null ? <span className="k-num" title="Critic score out of 5">{entry.critic_score.toFixed(1)}</span> : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
