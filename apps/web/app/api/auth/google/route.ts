import { createHash, randomBytes } from "node:crypto";
import { config } from "@kiln/config";
import { NextResponse } from "next/server";
import { cookieOptions, NO_STORE } from "../../../../lib/auth/http";
import { googleAuthoriseUrl } from "../../../../lib/auth/supabase";

export const dynamic = "force-dynamic";

/** Starts Google sign-in. The verifier cookie ties the callback to this browser. */
export async function GET(): Promise<Response> {
  if (!config().supabaseAuth) return NextResponse.redirect(new URL("/login", config().APP_URL));
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const callback = new URL("/api/auth/callback", config().APP_URL).href;
  const response = NextResponse.redirect(googleAuthoriseUrl(callback, challenge), { headers: NO_STORE });
  response.cookies.set("kiln_pkce", verifier, cookieOptions(600));
  return response;
}
