import { Badge, Empty, Panel, PanelHeader, formatAge, formatCount, formatMicros } from "@kiln/ui";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { operatorIncidents } from "../../../lib/console";
import { operatorEconomics } from "../../../lib/economics";
import { providerName, sentenceCase } from "../../../lib/labels";
import { McpTokenPanel } from "./mcp-token-panel";

export const metadata: Metadata = { title: "Console" };

const percent = (share: number) => `${Math.round(share * 100)}%`;
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

interface Column { label: string; text?: boolean }

function Ledger({ title, meta, empty, columns, rows }: { title: string; meta: string; empty: string; columns: Column[]; rows: { key: string; cells: ReactNode[] }[] }) {
  return (
    <Panel className="k-section">
      <PanelHeader title={title} meta={meta} />
      {rows.length === 0 ? <Empty title={empty} body="This fills in as customers subscribe and build." /> : (
        <div className="k-console-table"><table>
          <thead><tr>{columns.map((column) => <th key={column.label} scope="col" data-text={column.text || undefined}>{column.label}</th>)}</tr></thead>
          <tbody>{rows.map((row) => <tr key={row.key}>{row.cells.map((cell, index) => <td key={columns[index]?.label ?? index} data-text={columns[index]?.text || undefined}>{cell}</td>)}</tr>)}</tbody>
        </table></div>
      )}
    </Panel>
  );
}

export default async function ConsolePage() {
  const [{ accounts, expensiveRuns, archetypes, cohorts, drift }, { ownAccountId, connections, stuckRuns }] = await Promise.all([operatorEconomics(), operatorIncidents()]);
  const revenue = sum(accounts.map((account) => account.revenue));
  const cost = sum(accounts.map((account) => account.cost));
  const losing = accounts.filter((account) => account.margin < 0).length;
  const costShare = revenue === 0 ? 0 : Math.min(100, (cost / revenue) * 100);
  const link = (accountId: string, href: string, name: string) => (accountId === ownAccountId ? <Link className="k-link" href={href}>{name}</Link> : name);

  return (
    <>
      <header className="k-page-head"><div><h1 className="k-page-title">Margins and runs</h1><p className="k-page-lede">What each customer pays, what they cost to serve, and what is stuck.</p></div></header>

      <section className="k-margin" aria-label="Last seven days">
        <div>
          <p className="k-stat-label">Kept over seven days, before overheads</p>
          <p className="k-margin-value">{revenue === 0 ? "No revenue" : formatMicros(revenue - cost)}</p>
          <p className="k-muted">At weekly list price, before monthly and annual discounts</p>
        </div>
        <div>
          <div className="k-margin-bar" role="img" aria-label={`Cost is ${costShare.toFixed(1)}% of revenue`}>{cost > 0 ? <i style={{ width: `${costShare}%` }} /> : null}<i data-part="kept" /></div>
          <div className="k-margin-key"><span>Cost to serve {formatMicros(cost)}</span><span>Weekly revenue {formatMicros(revenue)}</span></div>
        </div>
      </section>

      {drift.length > 0 ? (
        <Ledger
          title="Subscriptions that differ from Stripe"
          meta="Found by the last nightly check. Nothing was changed."
          empty="No differences"
          columns={[{ label: "Subscription" }, { label: "Problem", text: true }, { label: "KILN", text: true }, { label: "Stripe", text: true }]}
          rows={drift.map((item, index) => ({ key: `${item.subscription}-${index}`, cells: [item.subscription, sentenceCase(item.problem), item.here ?? "None", item.stripe ?? "None"] }))}
        />
      ) : null}

      <div className="k-console-grid">
        <Panel>
          <PanelHeader title="Waiting or stopped" />
          {stuckRuns.length === 0 ? <Empty title="Nothing is stuck" body="Failed, paused and waiting runs are listed here." /> : stuckRuns.map((run) => (
            <div key={run.id} className="k-row"><span>{link(run.account_id, `/runs/${run.id}`, run.venture_name)} <small className="k-muted">{run.account_name}</small></span><Badge tone={run.status === "failed" ? "critical" : "warning"}>{sentenceCase(run.status)}</Badge></div>
          ))}
        </Panel>
        <Panel>
          <PanelHeader title="Connections needing attention" />
          {connections.length === 0 ? <Empty title="All connections healthy" body="Expired or failing connections are listed here." /> : connections.map((row) => (
            <div key={`${row.venture_id}-${row.provider}`} className="k-row"><span>{link(row.account_id, `/ventures/${row.venture_id}`, row.venture_name)}, {providerName(row.provider)}</span><span className="k-connection-state"><span className="k-muted">{row.last_sync_at ? formatAge(row.last_sync_at) : "Never synced"}</span><Badge tone="warning">{row.status}</Badge></span></div>
          ))}
        </Panel>
      </div>

      <Ledger
        title="Margin by account"
        meta={losing > 0 ? `${formatCount(losing)} cost more than they paid this week` : "Lowest margin first"}
        empty="No accounts have a plan yet"
        columns={[{ label: "Account" }, { label: "Plan", text: true }, { label: "Pays weekly" }, { label: "Cost, 7 days" }, { label: "Margin" }, { label: "Weekly credits used" }]}
        rows={accounts.map((account) => ({ key: account.id, cells: [
          <>{account.name}{account.status === "active" ? null : <small>{sentenceCase(account.status)}</small>}</>,
          account.plan ?? "None", formatMicros(account.revenue), formatMicros(account.cost),
          <strong key="margin" className={account.margin < 0 ? "k-decision-stop" : undefined}>{formatMicros(account.margin)}</strong>,
          account.creditShare === undefined ? "None" : percent(account.creditShare),
        ] }))}
      />

      <Ledger
        title="Most expensive runs"
        meta="External spend is paid by the customer and left out of margin."
        empty="No run has cost anything yet"
        columns={[{ label: "Run" }, { label: "Status", text: true }, { label: "Model" }, { label: "Images" }, { label: "Tools" }, { label: "External" }, { label: "Total" }]}
        rows={expensiveRuns.map((run) => ({ key: run.id, cells: [
          <>{run.venture}<small>{run.account}</small></>, sentenceCase(run.status),
          ...[run.model, run.image, run.tool, run.external].map((value, index) => <span key={index} className={value === 0 ? "k-muted" : undefined}>{formatMicros(value)}</span>),
          <strong key="total">{formatMicros(run.model + run.image + run.tool + run.external)}</strong>,
        ] }))}
      />

      <Ledger
        title="Cost per completed venture"
        meta="Includes every run the venture needed, not only the one that finished."
        empty="No venture has been completed yet"
        columns={[{ label: "Kind" }, { label: "Ventures" }, { label: "Average cost" }]}
        rows={archetypes.map((row) => ({ key: row.archetype, cells: [sentenceCase(row.archetype), formatCount(row.ventures), formatMicros(Math.round(row.cost / row.ventures))] }))}
      />

      <Ledger
        title="Sign-ups by month"
        meta="How many subscribed, how many still pay, and what they pay now."
        empty="No accounts yet"
        columns={[{ label: "Month" }, { label: "Signed up" }, { label: "Subscribed" }, { label: "Still paying" }, { label: "Revenue per week" }, { label: "Per payer" }]}
        rows={cohorts.map((row) => ({ key: row.month, cells: [
          row.month, formatCount(row.signups), formatCount(row.subscribed),
          row.subscribed > 0 ? `${formatCount(row.paying)} (${percent(row.paying / row.subscribed)})` : formatCount(row.paying),
          formatMicros(row.revenue), row.paying > 0 ? formatMicros(Math.round(row.revenue / row.paying)) : "None",
        ] }))}
      />

      <McpTokenPanel />
    </>
  );
}
