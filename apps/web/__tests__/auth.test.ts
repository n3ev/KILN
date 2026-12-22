import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resetConfigCache } from "@kiln/config";
import { sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const testDataDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../.kiln/web-auth-test-pgdata");
process.env["KILN_PGDATA"] = testDataDir;

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
}));

const APP = "https://kiln.example";
const CODE = "424242";
/** Verified identities the stand-in provider knows, by email. */
const uids = new Map<string, string>();
const providerCalls: string[] = [];

const provider = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
  const path = String(url).replace("https://auth.example/auth/v1/", "");
  providerCalls.push(path);
  const body = init?.body ? JSON.parse(String(init.body)) as Record<string, string> : {};
  const user = (email: string) => {
    if (!uids.has(email)) uids.set(email, randomUUID());
    return Response.json({ access_token: "unused", user: { id: uids.get(email), email, user_metadata: { full_name: "Ada Potter" } } });
  };
  if (path === "otp") return Response.json({});
  if (path === "verify") return body["token"] === CODE ? user(body["email"] ?? "") : Response.json({}, { status: 403 });
  if (path === "token?grant_type=pkce") return body["auth_code"] === "good" ? user("google@example.test") : Response.json({}, { status: 400 });
  return Response.json({}, { status: 500 });
});

let db: typeof import("@kiln/db");
let session: typeof import("../lib/session");
let otp: typeof import("../app/api/auth/otp/route");
let verify: typeof import("../app/api/auth/verify/route");
let callback: typeof import("../app/api/auth/callback/route");
let signout: typeof import("../app/api/auth/signout/route");
let intake: typeof import("../app/api/intake/route");
let tokens: typeof import("../app/api/mcp/tokens/route");

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`${APP}/api/auth`, {
    method: "POST",
    headers: { origin: APP, host: "kiln.example", "x-forwarded-for": "10.0.0.1", ...headers },
    body: JSON.stringify(body),
  });

const cookieFrom = (response: Response, name = "kiln_session"): string | undefined =>
  response.headers.getSetCookie().find((value) => value.startsWith(`${name}=`))?.split(";")[0]?.slice(name.length + 1);

async function signIn(email: string): Promise<Response> {
  const response = await verify.POST(post({ email, code: CODE }));
  const token = cookieFrom(response);
  if (token) jar.set("kiln_session", token);
  return response;
}

const query = async <T>(statement: ReturnType<typeof sql>): Promise<T[]> =>
  db.asServiceRole(await db.getDb(), async (tx) => db.rowsOf<T>(await tx.execute(statement)));

beforeAll(async () => {
  rmSync(testDataDir, { recursive: true, force: true });
  vi.stubEnv("SUPABASE_URL", "https://auth.example/");
  vi.stubEnv("SUPABASE_ANON_KEY", "anon");
  vi.stubEnv("APP_URL", APP);
  vi.stubGlobal("fetch", provider);
  resetConfigCache();
  db = await import("@kiln/db");
  await (await import("@kiln/db/migrate")).applySchema();
  session = await import("../lib/session");
  otp = await import("../app/api/auth/otp/route");
  verify = await import("../app/api/auth/verify/route");
  callback = await import("../app/api/auth/callback/route");
  signout = await import("../app/api/auth/signout/route");
  intake = await import("../app/api/intake/route");
  tokens = await import("../app/api/mcp/tokens/route");
}, 60_000);

beforeEach(() => jar.clear());
afterEach(async () => { await query(sql`DELETE FROM auth_attempts`); });
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetConfigCache();
  await db.closeDb();
  rmSync(testDataDir, { recursive: true, force: true });
});

describe("email sign-in", () => {
  it("creates one account on first sign-in and reuses it afterwards", async () => {
    const first = await signIn(" Ada@Example.test ".trim());
    expect(first.status).toBe(200);
    const created = await session.requireSession();
    expect(created).toMatchObject({ email: "ada@example.test", name: "Ada Potter", role: "owner", mode: "supabase" });

    await signIn("ada@example.test");
    expect((await session.requireSession()).accountId).toBe(created.accountId);
    expect(await query(sql`SELECT id FROM users WHERE email = 'ada@example.test'`)).toHaveLength(1);
  });

  it("creates one account when two tabs finish together", async () => {
    const replies = await Promise.all([signIn("tabs@example.test"), signIn("tabs@example.test")]);
    expect(replies.map((reply) => reply.status)).toEqual([200, 200]);
    expect(await query(sql`SELECT id FROM users WHERE email = 'tabs@example.test'`)).toHaveLength(1);
  });

  it("stores only a hash and sends a hardened cookie", async () => {
    const response = await signIn("hash@example.test");
    const header = response.headers.getSetCookie()[0] ?? "";
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/Secure/i);
    expect(header).toMatch(/SameSite=lax/i);
    const token = cookieFrom(response) ?? "";
    expect(await query(sql`SELECT id FROM web_sessions WHERE token_hash = ${token}`)).toHaveLength(0);
  });

  it("refuses a wrong code without a session", async () => {
    const response = await verify.POST(post({ email: "ada@example.test", code: "000000" }));
    expect(response.status).toBe(400);
    expect(cookieFrom(response)).toBeUndefined();
  });

  it("stops code guessing even when each guess uses a new IP", async () => {
    for (let i = 0; i < 10; i++) {
      await verify.POST(post({ email: "victim@example.test", code: "000000" }, { "x-forwarded-for": `10.1.0.${i}` }));
    }
    const blocked = await verify.POST(post({ email: "victim@example.test", code: CODE }, { "x-forwarded-for": "10.1.1.1" }));
    expect(blocked.status).toBe(429);
  });

  it("limits how many codes one inbox can be sent", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await otp.POST(post({ email: "inbox@example.test" }))).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it("refuses posts from another site before contacting the provider", async () => {
    const before = providerCalls.length;
    for (const origin of ["https://evil.example", "null"]) {
      expect((await verify.POST(post({ email: "ada@example.test", code: CODE }, { origin }))).status).toBe(403);
    }
    expect(providerCalls).toHaveLength(before);
  });
});

describe("identity linking", () => {
  it("lets an invited member claim their seat", async () => {
    const [account] = await query<{ id: string }>(sql`INSERT INTO accounts (name) VALUES ('Team') RETURNING id`);
    await query(sql`INSERT INTO users (account_id, email, role) VALUES (${account?.id}, 'member@example.test', 'member')`);
    await signIn("member@example.test");
    expect(await session.requireSession()).toMatchObject({ accountId: account?.id, role: "member" });
  });

  it("refuses an email held by a different identity", async () => {
    await signIn("moved@example.test");
    jar.clear();
    uids.set("moved@example.test", randomUUID());
    expect((await signIn("moved@example.test")).status).toBe(409);
    expect(await session.currentSession()).toBeUndefined();
  });
});

describe("Google callback", () => {
  const request = (query: string, cookie = "") => new NextRequest(`${APP}/api/auth/callback${query}`, { headers: { cookie } });

  it("signs in only the browser that started the flow", async () => {
    const without = await callback.GET(request("?code=good"));
    expect(without.headers.get("location")).toBe(`${APP}/login?error=google`);
    expect(cookieFrom(without)).toBeUndefined();

    const response = await callback.GET(request("?code=good", "kiln_pkce=verifier"));
    expect(response.headers.get("location")).toBe(`${APP}/ventures`);
    expect(cookieFrom(response)).toBeTruthy();
  });

  it("returns to the login page when the code is refused", async () => {
    const response = await callback.GET(request("?code=bad", "kiln_pkce=verifier"));
    expect(response.headers.get("location")).toBe(`${APP}/login?error=google`);
  });
});

describe("signed-in boundary", () => {
  it("answers 401 to a signed-out API call", async () => {
    expect((await intake.POST(post({}))).status).toBe(401);
  });

  it("ends the session on the server at sign-out and at expiry", async () => {
    await signIn("leaver@example.test");
    const token = jar.get("kiln_session") ?? "";
    await signout.POST(post({}, { cookie: `kiln_session=${token}` }));
    expect(await session.currentSession()).toBeUndefined();

    await signIn("leaver@example.test");
    await query(sql`UPDATE web_sessions SET expires_at = now() - interval '1 second'`);
    expect(await session.currentSession()).toBeUndefined();
  });

  it("does not make a customer who owns their account a KILN operator", async () => {
    await signIn("owner@example.test");
    expect(session.isOperator(await session.requireSession())).toBe(false);
    expect((await tokens.GET(post({}))).status).toBe(403);
  });

  it("keeps sessions and attempts out of reach of tenant queries", async () => {
    await signIn("tenant@example.test");
    const rows = await session.withSessionAccount(async (tx) => [
      ...db.rowsOf(await tx.execute(sql`SELECT id FROM web_sessions`)),
      ...db.rowsOf(await tx.execute(sql`SELECT id FROM auth_attempts`)),
    ]);
    expect(rows).toEqual([]);
  });
});
