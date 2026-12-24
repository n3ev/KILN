"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Field, Panel, PanelHeader, Textarea, formatDateTime } from "@kiln/ui";
import { providerName } from "../../../lib/labels";
import type { HandoverSummary } from "../../../lib/handover";

const KEY_COMMANDS = `openssl genpkey -algorithm X25519 -out kiln-break-glass-private.pem
openssl pkey -in kiln-break-glass-private.pem -pubout -out kiln-break-glass-public.pem`;

const HOLDERS: Readonly<Record<string, string>> = { registrar: "Domain registrar", dns: "DNS host", "kiln-assets": "KILN storage" };
const CUSTODY: Readonly<Record<string, string>> = { managed: "held by KILN for you", delegated: "yours, operated by KILN", transferred: "transferred to you" };

function messageFrom(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") return body.error;
  return fallback;
}

export function HandoverClient({ summary }: { summary: HandoverSummary }) {
  const router = useRouter();
  const [publicKey, setPublicKey] = useState("");
  const [keyState, setKeyState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [keyMessage, setKeyMessage] = useState("");
  const [starting, setStarting] = useState<string>();
  const [ventureMessages, setVentureMessages] = useState<Record<string, string>>({});

  async function registerKey(): Promise<void> {
    setKeyState("saving");
    setKeyMessage("");
    const response = await fetch("/api/handover/key", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ publicKeyPem: publicKey }),
    });
    const body = await response.json().catch(() => null) as unknown;
    if (!response.ok) {
      setKeyState("error");
      setKeyMessage(messageFrom(body, "The public key could not be registered."));
      return;
    }
    setKeyState("saved");
    setKeyMessage("Public key registered. Keep the private key somewhere KILN cannot access.");
    setPublicKey("");
    router.refresh();
  }

  async function start(ventureId: string): Promise<void> {
    setStarting(ventureId);
    setVentureMessages((current) => ({ ...current, [ventureId]: "" }));
    const response = await fetch("/api/handover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ventureId, idempotencyKey: crypto.randomUUID() }),
    });
    const body = await response.json().catch(() => null) as unknown;
    setStarting(undefined);
    if (!response.ok) {
      setVentureMessages((current) => ({ ...current, [ventureId]: messageFrom(body, "Handover could not be started.") }));
      return;
    }
    setVentureMessages((current) => ({ ...current, [ventureId]: "Packet assembled and encrypted. The five working days start now, and nothing stops working while you check it." }));
    router.refresh();
  }

  const ready = summary.key.registered;
  return (
    <div className="k-handover">
      <section className="k-handover-key" aria-labelledby="recovery-key">
        <header>
          <h2 id="recovery-key">{ready ? "Your recovery key is registered" : "First, a key only you hold"}</h2>
          <p>Everything KILN hands over is encrypted to this key, so nobody else can open it, KILN included.</p>
        </header>
        <details open={!ready}>
          <summary>{ready ? "Replace the key" : "Make and register a key"}</summary>
          <ol>
            <li><p>Run this on your own computer. It makes two files.</p><pre>{KEY_COMMANDS}</pre></li>
            <li>
              <Field label="Paste the public key" htmlFor="break-glass-public-key" hint="The contents of kiln-break-glass-public.pem. Never paste the private file.">
                <Textarea id="break-glass-public-key" rows={4} value={publicKey} onChange={(event) => { setPublicKey(event.target.value); setKeyState("idle"); }} placeholder="-----BEGIN PUBLIC KEY-----" spellCheck={false} />
              </Field>
            </li>
          </ol>
          <Button variant="primary" size="sm" disabled={!publicKey.trim() || keyState === "saving"} onClick={() => void registerKey()}>
            {keyState === "saving" ? "Checking the key…" : ready ? "Replace public key" : "Register public key"}
          </Button>
          {ready ? <p className="k-panel-meta">A new key applies to packets made from now on. Keep the old private key until those are replaced.</p> : null}
        </details>
        {keyMessage ? <p role={keyState === "error" ? "alert" : "status"} className={keyState === "error" ? "k-decision-stop" : "k-decision-ok"}>{keyMessage}</p> : null}
        {summary.key.registeredAt ? <p className="k-panel-meta">Registered {formatDateTime(summary.key.registeredAt)}. Fingerprint <code>{summary.key.fingerprint?.slice(0, 16)}</code></p> : null}
      </section>

      {summary.ventures.map((venture) => {
        const transferred = venture.ownershipMode === "transferred";
        const empty = venture.assets.length === 0;
        const message = ventureMessages[venture.id];
        return (
          <Panel key={venture.id}>
            <PanelHeader
              title={venture.name}
              meta={empty ? "Nothing to hand over yet. Accounts appear here as the build opens them." : `${venture.assets.length} accounts and files, ${CUSTODY[venture.ownershipMode] ?? venture.ownershipMode}`}
              action={empty ? undefined : (
                <Button variant="secondary" size="sm" disabled={!ready || transferred || starting === venture.id} onClick={() => void start(venture.id)}>
                  {starting === venture.id ? "Encrypting…" : transferred ? "Already yours" : "Start handover"}
                </Button>
              )}
            />
            {empty ? null : (
              <ul className="k-handover-assets">
                {venture.assets.map((asset) => (
                  <li key={asset.id}>
                    <strong>{asset.displayName}</strong>
                    <span>{HOLDERS[asset.provider] ?? providerName(asset.provider)}</span>
                    {asset.status === "active" ? null : <Badge>{asset.status}</Badge>}
                  </li>
                ))}
              </ul>
            )}
            {venture.latestPacket || message ? (
              <div className="k-handover-status">
                {message ? <p role="status" className={message.includes("could not") ? "k-decision-stop" : "k-decision-ok"}>{message}</p> : null}
                {venture.latestPacket ? <p className="k-panel-meta">Latest encrypted packet: {venture.latestPacket.status}, {formatDateTime(venture.latestPacket.createdAt)}.</p> : null}
                {venture.latestPacket ? (
                  <div className="k-handover-packet">
                    <Button asChild size="sm"><a href={`/api/handover/packets/${venture.latestPacket.id}`} download>Download packet</a></Button>
                    <p>To open it, download <a className="k-text-link" href="/kiln-decrypt.mjs" download>kiln-decrypt.mjs</a> into the same folder as your private key and run this. It needs only Node 18.</p>
                    <pre>{`node kiln-decrypt.mjs kiln-handover-${venture.latestPacket.id}.json kiln-break-glass-private.pem > venture.json`}</pre>
                  </div>
                ) : null}
              </div>
            ) : null}
          </Panel>
        );
      })}
    </div>
  );
}
