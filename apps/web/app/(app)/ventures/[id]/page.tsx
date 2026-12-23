import type { MetricKey } from "@kiln/contracts";
import { METRICS } from "@kiln/contracts";
import { Badge, Button, Empty, Panel, PanelHeader, formatAge, formatCount, formatMicros, formatRatio } from "@kiln/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TrendChart, type TrendSeries } from "../../../../components/trend-chart";
import { getVenture } from "../../../../lib/queries";
import { getVentureOverview } from "../../../../lib/venture-dashboard";
import { DigestPanel } from "./digest-panel";
import { ProductTable } from "./product-table";
import { providerName } from "../../../../lib/labels";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  return { title: (await getVenture((await params).id))?.name ?? "Venture" };
}

const TREND: ReadonlyArray<[MetricKey, string]> = [["revenue_gross", "Revenue"], ["orders", "Orders"], ["contribution_margin", "Margin"], ["sessions", "Sessions"]];

/** The venture dashboard — the one screen that says how the business is doing. */
export default async function VenturePage({ params }: Params) {
  const { id } = await params;
  const [venture, overview] = await Promise.all([getVenture(id), getVentureOverview(id)]);
  if (!venture || !overview) notFound();
  const { dashboard, digest, connections, latestRunId } = overview;
  const { revenue_gross: revenue, orders, contribution_margin: margin, sessions } = dashboard.metrics;
  const money = (micros: number | null | undefined) =>
    micros === null || micros === undefined ? "No reading" : dashboard.currency ? formatMicros(micros, dashboard.currency) : "Currency unavailable";
  const number = (value: number | null | undefined) => (value === null || value === undefined ? "No reading" : formatCount(value));
  const stale = connections.filter((connection) => connection.stale);
  const series = TREND.flatMap(([key, label]): TrendSeries[] => {
    const summary = dashboard.metrics[key];
    return summary ? [{ id: key, label, unit: METRICS[key].unit === "micros" ? "money" : "count", days: summary.days, previousDays: summary.previousDays }] : [];
  });

  return (
    <>
      <header className="k-page-head">
        <div>
          <h1 className="k-page-title">{venture.name}</h1>
          <p className="k-page-lede">{venture.primary_domain ?? "No domain yet"}</p>
        </div>
        <div className="k-head-actions">
          <Badge tone={venture.status === "live" ? "positive" : "neutral"}>{venture.status}</Badge>
          {latestRunId ? <Button asChild size="sm"><Link href={`/runs/${latestRunId}`}>Watch the build</Link></Button> : null}
          <Button asChild size="sm"><Link href={`/artifacts?venture=${venture.id}`}>See its artifacts</Link></Button>
        </div>
      </header>

      {stale.map((connection) => (
        <div key={connection.provider} className="k-banner k-banner-warning k-venture-banner" role="status">
          <strong>{providerName(connection.provider)} {connection.status === "expired" || connection.status === "revoked" ? "needs reconnecting" : "is out of date"}.</strong>{" "}
          {connection.lastSyncAt ? `Last synced ${formatAge(connection.lastSyncAt)}.` : "It has never synced."} Figures from it below stop there.
        </div>
      ))}

      {!digest ? (
        <Panel>
          <Empty title="No trading data yet" body={venture.status === "building" ? "This venture is still being built. Its numbers start arriving here the day after it opens." : "Connect a store, payment or analytics account and its numbers appear here after the first full day."} />
        </Panel>
      ) : (
        <>
          <section className="k-morning" aria-label="Yesterday and the operator digest">
            <div className="k-yesterday">
              <p className="k-stat-label">Revenue yesterday</p>
              <p className="k-yesterday-value">{money(revenue?.yesterday)}</p>
              <p className="k-muted">{revenue?.baseline ? `Daily average last week ${money(revenue.baseline)}` : "No earlier week to compare"}</p>
              <dl>
                <div><dt>Orders</dt><dd>{number(orders?.yesterday)}</dd></div>
                <div><dt>Margin</dt><dd>{money(margin?.yesterday)}</dd></div>
                <div><dt>Sessions</dt><dd>{number(sessions?.yesterday)}</dd></div>
              </dl>
            </div>
            <DigestPanel digest={digest} currency={dashboard.currency} />
          </section>

          <Panel className="k-section">
            <div className="k-window-stats">
              <WindowStat label="Revenue, 30 days" value={money(revenue?.total)} delta={revenue?.deltaPct} />
              <WindowStat label="Orders, 30 days" value={number(orders?.total)} delta={orders?.deltaPct} />
              <WindowStat label="Margin after costs" value={money(margin?.total)} delta={margin?.deltaPct} />
              <WindowStat label="Average order" value={money(dashboard.averageOrder?.value)} delta={change(dashboard.averageOrder?.value, dashboard.averageOrder?.previous)} />
              <WindowStat label="Conversion" value={dashboard.conversion ? formatRatio(dashboard.conversion.rate) : "No reading"} delta={change(dashboard.conversion?.rate, dashboard.conversion?.previousRate)} />
            </div>
            <TrendChart series={series} currency={dashboard.currency} />
          </Panel>

          <div className="k-venture-columns">
            <Panel>
              <PanelHeader title="What sold" meta="Units over 30 days, beside the 30 days before" />
              <ProductTable products={dashboard.products} currency={dashboard.currency} />
            </Panel>
            <div className="k-stack">
              <Panel>
                <PanelHeader title="From visit to repeat customer" meta="Over 30 days" />
                <ol className="k-funnel">
                  {dashboard.funnel.map((step) => (
                    <li key={step.label}><span>{step.label}</span><strong className="k-num">{formatCount(step.value)}</strong><small>{step.rate === null ? "" : step.label === "Orders" ? `${formatRatio(step.rate)} of sessions` : `${formatRatio(step.rate)} of customers`}</small></li>
                  ))}
                </ol>
              </Panel>
              <Panel>
                <PanelHeader title="Connections" />
                {connections.length === 0 ? <Empty title="Nothing connected" body="Connected accounts and their last sync appear here." /> : connections.map((connection) => (
                  <div className="k-row" key={connection.provider}>
                    <span>{providerName(connection.provider)}</span>
                    <span className="k-connection-state"><span className="k-muted">{connection.lastSyncAt ? `Synced ${formatAge(connection.lastSyncAt)}` : "Never synced"}</span><Badge tone={connection.stale ? "warning" : "positive"}>{connection.stale && connection.status === "healthy" ? "late" : connection.status}</Badge></span>
                  </div>
                ))}
              </Panel>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function change(value: number | undefined, previous: number | null | undefined): number | null {
  return value === undefined || !previous ? null : ((value - previous) / previous) * 100;
}

function WindowStat({ label, value, delta }: { label: string; value: string; delta: number | null | undefined }) {
  return (
    <div>
      <p className="k-stat-label">{label}</p>
      <p className="k-window-value">{value}</p>
      <p className={delta === null || delta === undefined ? "k-muted" : delta >= 0 ? "k-delta-good" : "k-delta-bad"}>
        {delta === null || delta === undefined ? "No comparison" : `${delta >= 0 ? "Up" : "Down"} ${Math.abs(delta).toFixed(1)}%`}
      </p>
    </div>
  );
}
