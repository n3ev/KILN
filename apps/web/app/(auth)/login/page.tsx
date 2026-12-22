import { config } from "@kiln/config";
import { Panel, PanelHeader } from "@kiln/ui";
import { redirect } from "next/navigation";
import { googleEnabled } from "../../../lib/auth/supabase";
import { currentSession } from "../../../lib/session";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

const ERRORS: Readonly<Record<string, string>> = {
  google: "Google sign-in did not finish. Try again, or use an email code.",
  conflict: "This email already belongs to a different sign-in. Contact support to reconnect it.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const live = config().supabaseAuth !== undefined;
  if (live && (await currentSession())) redirect("/ventures");
  const { error } = await searchParams;

  return (
    <main style={{ maxWidth: "42ch", margin: "0 auto", padding: "var(--k-space-9) var(--k-space-5)" }}>
      <div className="k-brand" style={{ marginBottom: "var(--k-space-6)" }}>
        <span className="k-brand-mark">KILN</span>
      </div>
      <Panel>
        <PanelHeader title="Sign in" meta={live ? "New here? The same steps create your account." : undefined} />
        {live ? (
          <LoginForm google={await googleEnabled()} initialError={error ? ERRORS[error] : undefined} />
        ) : (
          <div className="k-panel-body" style={{ color: "var(--k-text-muted)", fontSize: "var(--k-text-sm)" }}>
            Running offline, so authentication is bypassed and the seeded demo account is used.
            Set SUPABASE_URL and SUPABASE_ANON_KEY to enable real sign-in.
          </div>
        )}
      </Panel>
    </main>
  );
}
