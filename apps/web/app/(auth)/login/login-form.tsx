"use client";

import { Button, Field, Input } from "@kiln/ui";
import { useState, type FormEvent } from "react";

async function post(path: string, body: Record<string, string>): Promise<string | undefined> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => undefined);
  if (response?.ok) return undefined;
  const reply = await response?.json().catch(() => null) as { error?: unknown } | null | undefined;
  return typeof reply?.error === "string" ? reply.error : "Something went wrong. Try again.";
}

export function LoginForm({ google, initialError }: { google: boolean; initialError?: string }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    const failure = sent
      ? await post("/api/auth/verify", { email, code })
      : await post("/api/auth/otp", { email });
    if (!failure && sent) {
      // A full load, so no page rendered while signed out is reused.
      window.location.assign("/ventures");
      return;
    }
    setBusy(false);
    setError(failure);
    if (!failure) setSent(true);
  }

  return (
    <form className="k-panel-body" style={{ display: "grid", gap: "var(--k-space-4)" }} onSubmit={(event) => void submit(event)}>
      {sent ? (
        <Field label="Code" htmlFor="code" hint={`Sent to ${email}. It can take a minute to arrive.`}>
          <Input id="code" inputMode="numeric" autoComplete="one-time-code" required autoFocus value={code} onChange={(event) => setCode(event.target.value)} />
        </Field>
      ) : (
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </Field>
      )}
      {error ? <p role="alert" className="k-decision-stop">{error}</p> : null}
      <Button type="submit" variant="primary" disabled={busy}>
        {sent ? (busy ? "Checking…" : "Sign in") : busy ? "Sending…" : "Email me a code"}
      </Button>
      {sent ? (
        <Button type="button" variant="ghost" disabled={busy} onClick={() => { setSent(false); setCode(""); setError(undefined); }}>
          Use a different email
        </Button>
      ) : null}
      {google && !sent ? <Button asChild><a href="/api/auth/google">Continue with Google</a></Button> : null}
    </form>
  );
}
