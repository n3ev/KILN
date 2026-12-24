import { creditSummary, topUpOffer, type CreditSummary } from "@kiln/billing";
import { migrateEntitlements } from "@kiln/contracts";
import { rowsOf } from "@kiln/db";
import { Badge, Panel, PanelHeader, Stat, formatCents, formatCount } from "@kiln/ui";
import { sql } from "drizzle-orm";
import { sentenceCase } from "../../../lib/labels";
import { withSessionAccount } from "../../../lib/session";
import { BillingActions, PortalButton, TopUpButton } from "./billing-actions";

export const dynamic = "force-dynamic";

interface PlanRow {
  id: string;
  name: string;
  price_weekly_cents: number;
  entitlements: unknown;
  current: boolean;
  subscription_status: string | null;
}

async function billingView(): Promise<{ plans: PlanRow[]; credits: CreditSummary }> {
  return withSessionAccount(async (tx, session) => {
    const plans = rowsOf<PlanRow>(await tx.execute(sql`
      SELECT plan.id, plan.name, plan.price_weekly_cents, plan.entitlements,
             (account.plan_id = plan.id) AS current, subscription.status AS subscription_status
      FROM plans AS plan
      JOIN accounts AS account ON account.id = ${session.accountId}
      LEFT JOIN subscriptions AS subscription
        ON subscription.account_id = account.id AND subscription.plan_id = plan.id
      WHERE plan.active = true
      ORDER BY plan.price_weekly_cents ASC
    `));
    return { plans, credits: await creditSummary(tx, session.accountId) };
  });
}

const NOTICES: Readonly<Record<string, string>> = {
  changed: "Your plan is changing now. You were charged the difference for the rest of this period.",
  scheduled: "Your plan will change when the period you have paid for ends. You keep your current plan until then.",
};

export default async function Page({ searchParams }: { searchParams: Promise<{ plan?: string | string[] }> }) {
  const { plan: change } = await searchParams;
  const notice = typeof change === "string" ? NOTICES[change] : undefined;
  const view = await billingView();
  const current = view.plans.find((plan) => plan.current);
  const offer = current && topUpOffer({ entitlements: current.entitlements, priceWeeklyCents: Number(current.price_weekly_cents) });
  return (
    <>
      <div className="k-theatre-heading">
        <div>
          <h1 className="k-page-title">Billing</h1>
          <p className="k-page-lede">Charged weekly. When credits run out the build pauses and asks, so there is no bill you did not see coming.</p>
        </div>
        <PortalButton />
      </div>

      {notice ? <div className="k-banner" role="status" style={{ marginTop: "var(--k-space-5)" }}>{notice}</div> : null}

      <Panel style={{ marginTop: "var(--k-space-5)" }}>
        <PanelHeader
          title="Account position"
          meta="Credits pay for the AI and tools your builds use. Unused credits carry over."
          action={offer ? <TopUpButton credits={offer.credits} priceCents={offer.priceCents} /> : undefined}
        />
        <div className="k-grid k-grid-3">
          <Stat label="Current plan" value={current?.name ?? "None"} />
          <Stat label="Subscription" value={sentenceCase(current?.subscription_status ?? "Not started")} />
          <Stat label="Credit balance" value={formatCount(view.credits.balance)} />
        </div>
      </Panel>

      <div className="k-grid k-grid-3" style={{ marginTop: "var(--k-space-5)" }}>
        {view.plans.map((plan) => {
          const rights = migrateEntitlements(plan.entitlements);
          return (
            <Panel key={plan.id}>
              <PanelHeader
                title={plan.name}
                meta={`${formatCents(Number(plan.price_weekly_cents))} a week`}
                action={plan.current ? <Badge tone="positive">active</Badge> : undefined}
              />
              <div className="k-panel-body" style={{ display: "grid", gap: "var(--k-space-4)" }}>
                <ul style={{ display: "grid", gap: "var(--k-space-2)", color: "var(--k-text-muted)" }}>
                  <li>{rights["ventures.max"]} active venture{rights["ventures.max"] === 1 ? "" : "s"}</li>
                  <li>{rights["credits.weekly"].toLocaleString()} build credits each week</li>
                  <li>{rights["autonomy.max"] === "autonomous" ? "Can run unattended, inside your limits" : "Stops for you at four decisions"}</li>
                  <li>{sentenceCase(rights["model.tier.max"])} model tier</li>
                  <li>{rights["handover.included"] ? "Handover included" : "Handover available separately"}</li>
                </ul>
                <BillingActions planId={plan.id} current={plan.current} />
              </div>
            </Panel>
          );
        })}
      </div>
    </>
  );
}

