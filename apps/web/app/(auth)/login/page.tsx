import { config } from "@kiln/config";
import { Button } from "@kiln/ui";
import Link from "next/link";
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
    <main className="k-login">
      <Link className="k-brand-mark" href="/">KILN</Link>
      <h1>Sign in</h1>
      {live ? (
        <>
          <p>New here? The same steps create your account.</p>
          <LoginForm google={await googleEnabled()} initialError={error ? ERRORS[error] : undefined} />
        </>
      ) : (
        <>
          <p>This copy runs on its own with a demo account, so authentication is bypassed. Nothing you do here reaches a real shop, bank or domain.</p>
          <Button asChild variant="primary"><Link href="/ventures">Open the demo workshop</Link></Button>
        </>
      )}
    </main>
  );
}
