import { config } from "@kiln/config";
import { NextResponse, type NextRequest } from "next/server";
import { crossSite } from "../../../../lib/auth/http";
import { endSession, SESSION_COOKIE } from "../../../../lib/auth/sessions";

export const dynamic = "force-dynamic";

/** A plain form post, so signing out works before the page has hydrated. */
export async function POST(request: NextRequest): Promise<Response> {
  const refused = crossSite(request);
  if (refused) return refused;
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (token) await endSession(token);
  const response = NextResponse.redirect(new URL("/login", config().APP_URL), 303);
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
