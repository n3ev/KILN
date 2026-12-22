import { config } from "@kiln/config";
import { NextResponse } from "next/server";
import { currentSession, SessionAccessError } from "../session";
import { IdentityConflict, SESSION_COOKIE, SESSION_SECONDS } from "./sessions";
import { AuthProviderError } from "./supabase";

export const NO_STORE = { "cache-control": "no-store" } as const;

const secure = (): boolean => config().APP_URL.startsWith("https://");

/** Lax, so a link into KILN keeps you signed in but another site cannot post as you. */
export const cookieOptions = (maxAge: number) =>
  ({ httpOnly: true, secure: secure(), sameSite: "lax", path: "/", maxAge }) as const;

export function withSessionCookie(response: NextResponse, token: string): NextResponse {
  response.cookies.set(SESSION_COOKIE, token, cookieOptions(SESSION_SECONDS));
  return response;
}

/**
 * Refuses sign-in posts from other sites. SameSite does not cover these: they
 * need no cookie, and could otherwise sign someone into an attacker's account.
 */
export function crossSite(request: Request): Response | undefined {
  const origin = request.headers.get("origin");
  const host = origin ? URL.parse(origin)?.host : undefined;
  if (host && (host === request.headers.get("host") || host === new URL(config().APP_URL).host)) return undefined;
  return Response.json({ error: "Cross-site request refused." }, { status: 403, headers: NO_STORE });
}

export function authFailure(error: unknown): Response {
  if (error instanceof IdentityConflict) {
    return Response.json({ error: error.message }, { status: 409, headers: NO_STORE });
  }
  if (error instanceof AuthProviderError) {
    const status = error.kind === "rejected" ? 400 : error.kind === "rate_limited" ? 429 : 503;
    return Response.json({ error: error.message }, { status, headers: NO_STORE });
  }
  throw error;
}

/** Wraps a customer API route so refusals are JSON, not redirects or a 500. */
export function signedIn<Args extends unknown[]>(
  handler: (request: Request, ...args: Args) => Promise<Response>,
): (request: Request, ...args: Args) => Promise<Response> {
  return async (request, ...args) => {
    if (!(await currentSession())) {
      return Response.json({ error: "Sign in to continue.", code: "signed_out" }, { status: 401, headers: NO_STORE });
    }
    try {
      return await handler(request, ...args);
    } catch (error) {
      if (!(error instanceof SessionAccessError)) throw error;
      return Response.json({ error: error.message, code: error.code }, { status: 403, headers: NO_STORE });
    }
  };
}
