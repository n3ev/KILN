import type { AccountStanding, CreditSummary } from "@kiln/billing";
import Link from "next/link";
import type { ReactNode } from "react";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

function message(standing: Exclude<AccountStanding, { state: "good" }>): string {
  if (standing.state === "grace") {
    return `Your last payment failed. Everything keeps working until ${day(standing.pausesAt)}, then your ventures pause.`;
  }
  const cause = standing.subscribed ? "because payment is overdue" : "because your subscription ended";
  const base = `Your ventures have been paused since ${day(standing.since)} ${cause}. Nothing has been deleted.`;
  return standing.retentionNotice
    ? `${base} You can export your data at any time from Data & privacy.`
    : base;
}

function Banner({ children }: { children: ReactNode }) {
  return (
    <div className="k-banner k-banner-warning" role="status" style={{ marginBottom: "var(--k-space-5)" }}>
      {children}
    </div>
  );
}

export function StandingBanner({ standing, credits }: { standing: AccountStanding; credits: CreditSummary }) {
  if (standing.state === "good") {
    if (credits.state === "ok") return null;
    return (
      <Banner>
        {credits.state === "out"
          ? "Your build credits have run out, so builds are paused. They continue when you top up or your weekly credits arrive."
          : `You have ${credits.balance.toLocaleString("en-GB")} build credits left. Builds pause when they run out.`}
        {" "}<Link href="/billing">Top up credits</Link>
      </Banner>
    );
  }
  const action = standing.state === "paused" && !standing.subscribed ? "Choose a plan" : "Update payment method";
  return (
    <Banner>{message(standing)} <Link href="/billing">{action}</Link></Banner>
  );
}
