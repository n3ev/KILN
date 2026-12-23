import type { ReactNode } from "react";
import { Sidebar } from "../../components/sidebar";
import { listPendingCheckpoints, listVentures } from "../../lib/queries";
import { requireSession } from "../../lib/session";

// Every customer surface is database-backed. Static prerendering would open
// the embedded Postgres during `next build`, bake demo data into HTML, and fail
// on a clean checkout before `db:push` has run.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const [session, ventures, checkpoints] = await Promise.all([requireSession(), listVentures(), listPendingCheckpoints()]);

  return (
    <div className="k-shell">
      <Sidebar
        surface="workshop"
        label="Workspace"
        session={{ name: session.name, detail: session.mode === "offline" ? "Demo account, offline" : session.email }}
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
            { href: "/console", label: "Console" },
          ] },
        ]}
      />
      <main className="k-main">{children}</main>
    </div>
  );
}
