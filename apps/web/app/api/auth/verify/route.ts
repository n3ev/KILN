import { NextResponse } from "next/server";
import { z } from "zod";
import { authFailure, crossSite, NO_STORE, withSessionCookie } from "../../../../lib/auth/http";
import { allowAttempt, startSession } from "../../../../lib/auth/sessions";
import { AuthProviderError, verifyEmailCode } from "../../../../lib/auth/supabase";
import { clientIp } from "../../../../lib/rate-limit";

export const dynamic = "force-dynamic";

const Body = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  code: z.string().trim().regex(/^\d{6,10}$/),
});

const WRONG_CODE = "That code is wrong or has expired.";

export async function POST(request: Request): Promise<Response> {
  const refused = crossSite(request);
  if (refused) return refused;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: WRONG_CODE }, { status: 400, headers: NO_STORE });
  const { email, code } = parsed.data;
  try {
    if (!(await allowAttempt("verify", email, clientIp(request)))) {
      return Response.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429, headers: NO_STORE });
    }
    const token = await startSession(await verifyEmailCode(email, code));
    return withSessionCookie(NextResponse.json({ signedIn: true }, { headers: NO_STORE }), token);
  } catch (error) {
    if (error instanceof AuthProviderError && error.kind === "rejected") {
      return Response.json({ error: WRONG_CODE }, { status: 400, headers: NO_STORE });
    }
    return authFailure(error);
  }
}
