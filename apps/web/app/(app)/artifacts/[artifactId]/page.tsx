import { Badge, Empty, Tabs, formatAge } from "@kiln/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtifactReading } from "../../../../components/artifact-reading";
import { diffArtifacts } from "../../../../lib/artifact-diff";
import { sentenceCase } from "../../../../lib/labels";
import { getArtifactRecord } from "../../../../lib/library";

type Params = { params: Promise<{ artifactId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const record = await getArtifactRecord((await params).artifactId);
  return { title: record ? `${sentenceCase(record.entry.type)}, ${record.entry.venture_name}` : "Artifact" };
}

export default async function ArtifactPage({ params }: Params) {
  const record = await getArtifactRecord((await params).artifactId);
  if (!record) notFound();
  const { entry, artifact, previous, versions } = record;
  const changes = previous ? diffArtifacts(previous.content, artifact.content) : [];

  return (
    <div className="k-document">
      <div className="k-document-body">
        <p className="k-document-path"><Link className="k-text-link" href="/artifacts">Artifacts</Link> / <Link className="k-text-link" href={`/artifacts?venture=${entry.venture_id}`}>{entry.venture_name}</Link></p>
        <h1 className="k-page-title">{sentenceCase(entry.type)}</h1>
        <Tabs items={[
          { id: "read", label: "Read", content: <article className="k-artifact-reading"><ArtifactReading artifact={artifact} /></article> },
          { id: "changes", label: previous ? `Changes (${changes.length})` : "Changes", content: previous ? (
            changes.length === 0 ? <Empty title="No difference" body={`Versions ${previous.version} and ${artifact.version} hold the same content.`} /> :
            <div className="k-changes"><p className="k-muted">Version {previous.version} on the left, version {artifact.version} on the right.</p>{changes.map((change) => (
              <section key={change.path}><h2>{change.path.split(" / ").map(sentenceCase).join(" / ")}</h2><div className="k-diff"><pre data-side="before">{change.before ?? "Not present"}</pre><pre data-side="after">{change.after ?? "Removed"}</pre></div></section>
            ))}</div>
          ) : <Empty title="First version" body="There is nothing earlier to compare it with." /> },
          { id: "raw", label: "Raw JSON", content: <pre className="k-json-view k-json-page">{JSON.stringify(artifact.content, null, 2)}</pre> },
        ]} />
      </div>
      <aside className="k-document-side">
        <dl>
          <div><dt>Status</dt><dd>{sentenceCase(artifact.status)}</dd></div>
          <div><dt>Critic score</dt><dd>{artifact.quality.criticScore === undefined ? "Not scored" : `${artifact.quality.criticScore.toFixed(1)} of 5`}</dd></div>
          <div><dt>Made</dt><dd>{formatAge(artifact.createdAt)}</dd></div>
          {artifact.quality.degraded ? <div><dt>Quality</dt><dd><Badge tone="warning">degraded</Badge> A fallback model wrote this.</dd></div> : null}
          {artifact.quality.overridden ? <div><dt>Gate</dt><dd><Badge tone="critical">overridden</Badge> A person passed this by hand.</dd></div> : null}
        </dl>
        <h2>Versions</h2>
        <ol className="k-versions">{versions.map((version) => (
          <li key={version.id}><Link href={`/artifacts/${version.id}`} aria-current={version.id === entry.id ? "page" : undefined}><span>Version {version.version}</span><small>{sentenceCase(version.status)}{version.critic_score === null ? "" : `, scored ${version.critic_score.toFixed(1)}`}</small></Link></li>
        ))}</ol>
        <Link className="k-text-link" href={`/runs/${entry.run_id}`}>See where it was made</Link>
      </aside>
    </div>
  );
}
