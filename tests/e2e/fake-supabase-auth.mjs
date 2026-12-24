/** Stand-in for the Supabase Auth endpoints KILN calls. Accepts one code. */
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const CODE = "424242";

/** Stable per email, as a real user id would be. */
function userId(email) {
  const hex = createHash("sha256").update(email).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  const reply = (status, value) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(value));
  };
  if (request.url === "/auth/v1/settings") return reply(200, { external: { google: false } });
  if (request.url === "/auth/v1/otp") return reply(200, {});
  if (request.url === "/auth/v1/verify") {
    return body.token === CODE
      ? reply(200, { user: { id: userId(body.email), email: body.email, user_metadata: {} } })
      : reply(403, { error_code: "otp_expired" });
  }
  return reply(404, {});
}).listen(3103, "127.0.0.1");
