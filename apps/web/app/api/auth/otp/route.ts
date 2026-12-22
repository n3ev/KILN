import { z } from "zod";
import { authFailure, crossSite, NO_STORE } from "../../../../lib/auth/http";
import { allowAttempt } from "../../../../lib/auth/sessions";
import { sendEmailCode } from "../../../../lib/auth/supabase";
import { clientIp } from "../../../../lib/rate-limit";

export const dynamic = "force-dynamic";

const Body = z.object({ email: z.string().trim().toLowerCase().email().max(254) });

export async function POST(request: Request): Promise<Response> {
  const refused = crossSite(request);
  if (refused) return refused;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter a valid email address." }, { status: 400, headers: NO_STORE });
  try {
    if (!(await allowAttempt("send", parsed.data.email, clientIp(request)))) {
      return Response.json({ error: "Too many codes requested. Try again in an hour." }, { status: 429, headers: NO_STORE });
    }
    await sendEmailCode(parsed.data.email);
    return Response.json({ sent: true }, { headers: NO_STORE });
  } catch (error) {
    return authFailure(error);
  }
}
