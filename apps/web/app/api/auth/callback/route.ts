import { config } from "@kiln/config";
import { NextResponse, type NextRequest } from "next/server";
import { NO_STORE, withSessionCookie } from "../../../../lib/auth/http";
import { IdentityConflict, startSession } from "../../../../lib/auth/sessions";
import { AuthProviderError, exchangeGoogleCode } from "../../../../lib/auth/supabase";

export const dynamic = "force-dynamic";

const to = (path: string): NextResponse =>
  NextResponse.redirect(new URL(path, config().APP_URL), { headers: NO_STORE });

export async function GET(request: NextRequest): Promise<Response> {
  const code = request.nextUrl.searchParams.get("code");
  const verifier = request.cookies.get("kiln_pkce")?.value;
  if (!code || !verifier) return to("/login?error=google");
  try {
    const response = withSessionCookie(to("/ventures"), await startSession(await exchangeGoogleCode(code, verifier)));
    response.cookies.delete("kiln_pkce");
    return response;
  } catch (error) {
    if (error instanceof IdentityConflict) return to("/login?error=conflict");
    if (error instanceof AuthProviderError) return to("/login?error=google");
    throw error;
  }
}
