import type { ReactNode } from "react";
import { Sidebar } from "../../components/sidebar";
import { requireOperatorSession } from "../../lib/session";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await requireOperatorSession();
  return (
    <div className="k-shell k-shell-console">
      <Sidebar
        surface="console"
        label="Operator console"
        session={{ name: session.name, detail: "Local operator" }}
        groups={[
          { title: "Operate", items: [
            { href: "/console", label: "Margins and runs" },
            { href: "/console/abuse", label: "Abuse review" },
            { href: "/console/design", label: "Design gallery" },
          ] },
          { title: "Customer view", items: [{ href: "/runs", label: "Runs" }, { href: "/ventures", label: "Ventures" }] },
        ]}
      />
      <main className="k-main k-main-wide">{children}</main>
    </div>
  );
}
