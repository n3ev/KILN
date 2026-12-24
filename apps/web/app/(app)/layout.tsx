import type { ReactNode } from "react";
import { Sidebar } from "../../components/sidebar";
import { currentCredits, currentStanding } from "../../lib/account-standing";
import { listPendingCheckpoints, listVentures } from "../../lib/queries";
import { isOperator, requireSession } from "../../lib/session";
import { StandingBanner } from "./standing-banner";

// Every customer surface is database-backed. Static prerendering would open
// the embedded Postgres during `next build`, bake demo data into HTML, and fail
// on a clean checkout before `db:push` has run.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const [ventures, checkpoints, standing, credits] = await Promise.all([listVentures(), listPendingCheckpoints(), currentStanding(), currentCredits()]);

  return (
    <div className="k-shell">
      <Sidebar
        surface="workshop"
        label="Workspace"
        session={{ name: session.name, detail: session.mode === "offline" ? "Demo account, offline" : session.email }}
        canSignOut={session.mode === "supabase"}
        groups={[
          { title: "Build", items: [
            { href: "/intake", label: "New venture" },
            { href: "/runs", label: "Runs" },
            { href: "/approvals", label: "Approvals", count: checkpoints.length },
            { href: "/artifacts", label: "Artifacts" },
          ] },
          { title: "Ventures", empty: "None yet", items: ventures.map((venture) => ({ href: `/ventures/${venture.id}`, label: venture.name, status: venture.status })) },
          { title: "Account", items: [
            { href: "/billing", label: "Billing" },
            { href: "/settings/verification", label: "Verification" },
            ...(session.role === "owner" ? [{ href: "/settings/data", label: "Data and privacy" }] : []),
            { href: "/handover", label: "Handover" },
            ...(isOperator(session) ? [{ href: "/console", label: "Console" }] : []),
          ] },
        ]}
      />
      <main className="k-main">
        <StandingBanner standing={standing} credits={credits} />
        {children}
      </main>
    </div>
  );
}
