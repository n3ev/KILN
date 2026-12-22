import { Badge, Empty, Panel, PanelHeader, Stat, Table } from "@kiln/ui";
import type { ReactNode } from "react";
import { operatorEconomics } from "../../../lib/economics";
import { McpTokenPanel } from "./mcp-token-panel";

export const dynamic = "force-dynamic";

const dollars = (micros: number) => (micros / 1_000_000).toLocaleString("en-US", { style: "currency", currency: "USD" });
const percent = (share: number) => share.toLocaleString("en-US", { style: "percent", maximumFractionDigits: 0 });
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

function Section({ title, meta, empty, columns, rows }: {
  title: string;
  meta: string;
  empty: string;
  columns: ReactNode[];
  rows: ReactNode[][];
}) {
  return (
    <Panel style={{ marginTop: "var(--k-space-5)" }}>
      <PanelHeader title={title} meta={meta} />
      {rows.length === 0 ? <Empty title={empty} body="This fills in as customers subscribe and build." /> : <Table columns={columns} rows={rows} />}
    </Panel>
  );
}

export default async function Page() {
  const { accounts, expensiveRuns, archetypes, cohorts, drift } = await operatorEconomics();
  const revenue = sum(accounts.map((account) => account.revenue));
  const cost = sum(accounts.map((account) => account.cost));
  const losing = accounts.filter((account) => account.margin < 0).length;

  return (
    <>
      <h1 className="k-page-title">Operator console</h1>
      <p className="k-page-lede">What each customer pays, and what they cost to serve.</p>

      <Panel style={{ marginTop: "var(--k-space-5)" }}>
        <PanelHeader title="Last seven days" meta="Revenue is the weekly list price, before monthly and annual discounts." />
        <div className="k-grid k-grid-3">
          <Stat label="Weekly revenue" value={dollars(revenue)} />
          <Stat label="Cost to serve" value={dollars(cost)} />
          <Stat label="Margin" value={revenue > 0 ? `${dollars(revenue - cost)} · ${percent((revenue - cost) / revenue)}` : dollars(revenue - cost)} />
        </div>
      </Panel>

      {drift.length > 0 ? (
        <Section
          title="Subscriptions that differ from Stripe"
          meta="Found by the last nightly check. Nothing was changed."
          empty=""
          columns={["Subscription", "Problem", "KILN", "Stripe"]}
          rows={drift.map((item) => [item.subscription, item.problem.replace(/_/g, " "), item.here ?? "none", item.stripe ?? "none"])}
        />
      ) : null}

      <Section
        title="Margin by account"
        meta={losing > 0 ? `${losing} cost more than they paid this week` : "Lowest margin first"}
        empty="No accounts have a plan yet"
        columns={["Account", "Plan", "Pays weekly", "Cost, 7 days", "Margin", "Weekly credits used"]}
        rows={accounts.map((account) => [
          <span key="name">{account.name} {account.status === "active" ? null : <Badge>{account.status.replace("_", " ")}</Badge>}</span>,
          account.plan ?? "None",
          dollars(account.revenue),
          dollars(account.cost),
          <span key="margin" className={account.margin < 0 ? "k-decision-stop" : undefined}>{dollars(account.margin)}</span>,
          account.creditShare === undefined ? "–" : percent(account.creditShare),
        ])}
      />

      <Section
        title="Most expensive runs"
        meta="External spend is paid by the customer and left out of margin."
        empty="No run has cost anything yet"
        columns={["Venture", "Account", "Status", "Model", "Images", "Tools", "External", "Total"]}
        rows={expensiveRuns.map((run) => [
          run.venture,
          run.account,
          run.status.replace(/_/g, " "),
          dollars(run.model),
          dollars(run.image),
          dollars(run.tool),
          dollars(run.external),
          dollars(run.model + run.image + run.tool + run.external),
        ])}
      />

      <Section
        title="Cost per completed venture"
        meta="Includes every run the venture needed, not only the one that finished."
        empty="No venture has been completed yet"
        columns={["Type", "Ventures", "Average cost"]}
        rows={archetypes.map((row) => [row.archetype, row.ventures, dollars(row.cost / row.ventures)])}
      />

      <Section
        title="Sign-ups by month"
        meta="How many subscribed, how many still pay, and what they pay now."
        empty="No accounts yet"
        columns={["Month", "Signed up", "Subscribed", "Still paying", "Revenue per week", "Per payer"]}
        rows={cohorts.map((row) => [
          row.month,
          row.signups,
          row.subscribed,
          row.subscribed > 0 ? `${row.paying} · ${percent(row.paying / row.subscribed)}` : row.paying,
          dollars(row.revenue),
          row.paying > 0 ? dollars(row.revenue / row.paying) : "–",
        ])}
      />

      <McpTokenPanel />
    </>
  );
}
