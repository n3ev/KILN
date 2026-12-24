import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Empty, Panel, PanelHeader } from "@kiln/ui";
import { listVentures } from "../../../lib/queries";

const ARCHETYPES: Readonly<Record<string, string>> = { physical: "Physical products", digital: "Digital product", service: "Local service" };
const OWNERSHIP: Readonly<Record<string, string>> = { managed: "accounts held by KILN", delegated: "accounts held by you", transferred: "handed over to you" };

export const metadata: Metadata = { title: "Ventures" };

export default async function VenturesPage() {
  const ventures = await listVentures();
  return (
    <>
      <h1 className="k-page-title">Ventures</h1>
      <p className="k-page-lede">Every business KILN has built or is building for this account.</p>
      <Panel style={{ marginTop: "var(--k-space-5)" }}>
        <PanelHeader title="All ventures" meta={`${ventures.length} total`} />
        {ventures.length === 0 ? (
          <Empty title="Nothing here yet" body="Describe a business and KILN will start building it." action={<Link className="k-btn k-btn-primary k-btn-md" href="/intake">New venture</Link>} />
        ) : (
          ventures.map((v) => (
            <div key={v.id} className="k-row">
              <div>
                <Link href={`/ventures/${v.id}`} className="k-link" style={{ fontWeight: 540 }}>{v.name}</Link>
                <div style={{ color: "var(--k-text-muted)", fontSize: "var(--k-text-xs)" }}>
                  {ARCHETYPES[v.archetype] ?? v.archetype}, {OWNERSHIP[v.ownership_mode] ?? v.ownership_mode}{v.primary_domain ? `, ${v.primary_domain}` : ""}
                </div>
              </div>
              <Badge tone={v.status === "live" ? "positive" : "neutral"}>{v.status}</Badge>
            </div>
          ))
        )}
      </Panel>
    </>
  );
}
