import { config } from "@kiln/config";
import { z } from "zod";

/**
 * The five Supabase Auth calls KILN needs, over plain HTTP.
 *
 * Supabase proves who someone is; KILN then issues its own session (see
 * sessions.ts). Its tokens are read once and dropped, so nothing here refreshes
 * or stores them, which is most of what the official SDK is for.
 */

const VerifiedUser = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  user_metadata: z.object({ full_name: z.string().optional(), name: z.string().optional() }).passthrough().nullish(),
});

export interface VerifiedIdentity {
  readonly authUid: string;
  readonly email: string;
  readonly name?: string;
}

export class AuthProviderError extends Error {
  constructor(
    /** `rejected` is the person's input; `unavailable` is ours to fix. */
    readonly kind: "rejected" | "rate_limited" | "unavailable",
    message: string,
  ) {
    super(message);
    this.name = "AuthProviderError";
  }
}

function settings(): { url: string; anonKey: string } {
  const auth = config().supabaseAuth;
  if (!auth) throw new AuthProviderError("unavailable", "Sign-in is not configured.");
  return auth;
}

async function call(path: string, body?: Record<string, unknown>): Promise<unknown> {
  const { url, anonKey } = settings();
  let response: Response;
  try {
    response = await fetch(`${url}/auth/v1/${path}`, {
      method: body ? "POST" : "GET",
      headers: { apikey: anonKey, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new AuthProviderError("unavailable", "The sign-in service did not respond.");
  }
  if (response.status === 429) throw new AuthProviderError("rate_limited", "Too many attempts. Wait a minute and try again.");
  if (response.status >= 500) throw new AuthProviderError("unavailable", "The sign-in service is unavailable.");
  if (!response.ok) throw new AuthProviderError("rejected", "The sign-in service rejected the request.");
  return response.json().catch(() => null);
}

function identityFrom(payload: unknown): VerifiedIdentity {
  const parsed = z.object({ user: VerifiedUser }).safeParse(payload);
  if (!parsed.success) throw new AuthProviderError("unavailable", "The sign-in service returned no verified user.");
  const { id, email, user_metadata: meta } = parsed.data.user;
  const name = (meta?.full_name ?? meta?.name)?.trim();
  return { authUid: id, email: email.toLowerCase(), ...(name ? { name: name.slice(0, 120) } : {}) };
}

export async function sendEmailCode(email: string): Promise<void> {
  await call("otp", { email, create_user: true });
}

export async function verifyEmailCode(email: string, code: string): Promise<VerifiedIdentity> {
  return identityFrom(await call("verify", { type: "email", email, token: code }));
}

export function googleAuthoriseUrl(redirectTo: string, codeChallenge: string): string {
  const query = new URLSearchParams({
    provider: "google",
    redirect_to: redirectTo,
    code_challenge: codeChallenge,
    code_challenge_method: "s256",
  });
  return `${settings().url}/auth/v1/authorize?${query}`;
}

export async function exchangeGoogleCode(code: string, verifier: string): Promise<VerifiedIdentity> {
  return identityFrom(await call("token?grant_type=pkce", { auth_code: code, code_verifier: verifier }));
}

/** Google is offered only when the Supabase project has it switched on. */
export async function googleEnabled(): Promise<boolean> {
  try {
    const parsed = z.object({ external: z.object({ google: z.boolean() }).passthrough() }).safeParse(await call("settings"));
    return parsed.success && parsed.data.external.google;
  } catch {
    // Email sign-in still works, so the page should still load.
    return false;
  }
}
