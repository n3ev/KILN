import { z } from "zod";
import { signedIn } from "../../../../../lib/auth/http";
import { HandoverCommandError, readHandoverPacket } from "../../../../../lib/handover";

export const dynamic = "force-dynamic";

/** Downloads the encrypted packet. Only the customer's private key opens it. */
export const GET = signedIn(async (_request: Request, { params }: { params: Promise<{ packetId: string }> }) => {
  const packetId = z.string().uuid().safeParse((await params).packetId);
  if (!packetId.success) return Response.json({ error: "Packet not found." }, { status: 404 });
  try {
    const envelope = await readHandoverPacket(packetId.data);
    return new Response(`${JSON.stringify(envelope, null, 2)}\n`, {
      headers: {
        "cache-control": "private, no-store",
        "content-disposition": `attachment; filename="kiln-handover-${packetId.data}.json"`,
        "content-type": "application/json; charset=utf-8",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    if (!(error instanceof HandoverCommandError)) throw error;
    return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: { "cache-control": "no-store" } });
  }
});
