import { startTopUp } from "@kiln/billing";
import { config } from "@kiln/config";
import { requireSession } from "../../../../lib/session";
import { enforceMutationRateLimit } from "../../../../lib/rate-limit";
import { signedIn } from "../../../../lib/auth/http";

export const dynamic = "force-dynamic";

export const POST = signedIn(async (request: Request) => {
  const limited = await enforceMutationRateLimit(request, "billing.top-up", { accountLimit: 12, ipLimit: 8 });
  if (limited) return limited;
  const session = await requireSession();
  try {
    const checkout = await startTopUp({
      accountId: session.accountId,
      customerEmail: session.email,
      successUrl: `${config().APP_URL}/billing?top-up=success`,
      cancelUrl: `${config().APP_URL}/billing`,
    });
    return Response.json(checkout, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Top-up could not be created" },
      { status: 422 },
    );
  }
});
