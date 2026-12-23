import { Badge, Empty, Panel, PanelHeader, formatAge, formatCount, formatMicros } from "@kiln/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { getConsoleView } from "../../../lib/console";
import { playbookName, providerName, sentenceCase } from "../../../lib/labels";
import { McpTokenPanel } from "./mcp-token-panel";

export const metadata: Metadata = { title: "Console" };

export default async function ConsolePage() {
  const { position, runs, archetypes, connections, failures } = await getConsoleView();
  const price = (position.price_weekly_cents ?? 0) * 10_000;
  const kept = price - position.week_cost;
  const costShare = price === 0 ? 0 : Math.min(100, (position.week_cost / price) * 100);

  return (
    <>
      <header className="k-page-head"><div><h1 className="k-page-title">Margins and runs</h1><p className="k-page-lede">What this account pays, what it costs to serve, and what is stuck.</p></div></header>

      <section className="k-margin" aria-label="This week">
        <div>
          <p className="k-stat-label">Kept this week, before overheads</p>
          <p className="k-margin-value">{price === 0 ? "No plan" : formatMicros(kept)}</p>
          <p className="k-muted">{position.plan_name ?? "No"} plan, seven days to now</p>
        </div>
        <div>
          <div className="k-margin-bar" role="img" aria-label={`Cost is ${costShare.toFixed(1)}% of the weekly price`}>{position.week_cost > 0 ? <i style={{ width: `${costShare}%` }} /> : null}<i data-part="kept" /></div>
          <div className="k-margin-key"><span>Cost to serve {formatMicros(position.week_cost)}</span><span>Weekly price {formatMicros(price)}</span></div>
          <div className="k-margin-key"><span>Credits used {formatCount(Math.round(position.credits_spent / 1_000))}</span><span>Credits granted {formatCount(Math.round(position.credits_granted / 1_000))}</span></div>
        </div>
      </section>

      <Panel className="k-section">
        <PanelHeader title="Most expensive runs" meta="From the cost ledger. Runs on the simulated provider cost nothing." />
        {runs.length === 0 ? <Empty title="No runs yet" body="Each run appears here with its cost as soon as it spends." /> : (
          <div className="k-console-table"><table>
            <thead><tr><th scope="col">Run</th><th scope="col" data-text>Status</th><th scope="col">Model</th><th scope="col">Image</th><th scope="col">Tools</th><th scope="col">External</th><th scope="col">Total</th></tr></thead>
            <tbody>{runs.map((run) => (
              <tr key={run.id}>
                <td><Link className="k-link" href={`/runs/${run.id}`}>{run.venture_name}</Link><small>{playbookName(run.playbook_id)}{run.sandbox ? ", sandbox" : ""}</small></td>
                <td data-text>{sentenceCase(run.status)}</td>
                {[run.model, run.image, run.tool, run.external].map((value, index) => <td key={index} className={value === 0 ? "k-muted-cell" : undefined}>{formatMicros(value)}</td>)}
                <td><strong>{formatMicros(run.total)}</strong></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>

      <div className="k-console-grid">
        <Panel>
          <PanelHeader title="Cost of a finished venture" meta="Average across completed runs that recorded a cost" />
          {archetypes.length === 0 ? <Empty title="No costed runs" body="The first completed run with real spend sets this." /> : archetypes.map((row) => (
            <div key={row.playbook_id} className="k-row"><span>{playbookName(row.playbook_id)}</span><span className="k-num">{formatMicros(row.average)}<small className="k-muted"> from {row.completed} {row.completed === 1 ? "run" : "runs"}</small></span></div>
          ))}
        </Panel>
        <Panel>
          <PanelHeader title="Waiting or stopped" />
          {failures.length === 0 ? <Empty title="Nothing is stuck" body="Failed, paused and waiting runs are listed here." /> : failures.map((run) => (
            <div key={run.id} className="k-row"><Link className="k-link" href={`/runs/${run.id}`}>{run.venture_name}</Link><Badge tone={run.status === "failed" ? "critical" : "warning"}>{sentenceCase(run.status)}</Badge></div>
          ))}
        </Panel>
        <Panel>
          <PanelHeader title="Connections needing attention" />
          {connections.length === 0 ? <Empty title="All connections healthy" body="Expired or failing connections are listed here." /> : connections.map((row) => (
            <div key={`${row.venture_id}-${row.provider}`} className="k-row"><span><Link className="k-link" href={`/ventures/${row.venture_id}`}>{row.venture_name}</Link>, {providerName(row.provider)}</span><span className="k-connection-state"><span className="k-muted">{row.last_sync_at ? formatAge(row.last_sync_at) : "Never synced"}</span><Badge tone="warning">{row.status}</Badge></span></div>
          ))}
        </Panel>
      </div>
      <McpTokenPanel />
    </>
  );
}
