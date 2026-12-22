import type { AccountStanding } from "@kiln/billing";
import Link from "next/link";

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

export function StandingBanner({ standing }: { standing: AccountStanding }) {
  if (standing.state === "good") return null;
  const action = standing.state === "paused" && !standing.subscribed ? "Choose a plan" : "Update payment method";
  return (
    <div className="k-banner k-banner-warning" role="status" style={{ marginBottom: "var(--k-space-5)" }}>
      {message(standing)} <Link href="/billing">{action}</Link>
    </div>
  );
}
