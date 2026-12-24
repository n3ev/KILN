import { config } from "@kiln/config";
import { getDb, rowsOf, withAccount, type Database } from "@kiln/db";
import { sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { findSession, SESSION_COOKIE } from "./auth/sessions";

const OfflineIdentity = z.object({
  id: z.string().uuid(),
  account_id: z.string().uuid(),
  email: z.string().email(),
  name: z.string().nullable(),
  role: z.enum(["owner", "member", "admin"]),
});

export interface AppSession {
  readonly userId: string;
  readonly accountId: string;
  readonly email: string;
  readonly name: string;
  readonly role: "owner" | "member" | "admin";
  readonly mode: "offline" | "supabase";
}

export class SessionAccessError extends Error {
  constructor(
    readonly code: "owner_required" | "operator_required",
    message: string,
  ) {
    super(message);
    this.name = "SessionAccessError";
  }
}

export function assertOwnerSession(session: AppSession): AppSession {
  if (session.role !== "owner") {
    throw new SessionAccessError("owner_required", "Only the account owner can perform this action.");
  }
  return session;
}

let offlineSession: Promise<AppSession> | undefined;

async function loadOfflineSession(): Promise<AppSession> {
  const db = await getDb();
  // This is the authentication lookup, not a tenant data read. The email is a
  // unique seed identity and no customer-controlled value reaches the query.
  const row = rowsOf<unknown>(
    await db.execute(sql`
      SELECT id, account_id, email, name, role
      FROM users
      WHERE email = 'demo@kiln.local'
      LIMIT 1
    `),
  )[0];
  const identity = OfflineIdentity.safeParse(row);
  if (!identity.success) {
    throw new Error("The offline session is unavailable. Run `pnpm db:push && pnpm seed` first.");
  }
  return {
    userId: identity.data.id,
    accountId: identity.data.account_id,
    email: identity.data.email,
    name: identity.data.name ?? "Demo owner",
    role: identity.data.role,
    mode: "offline",
  };
}

/**
 * Who is calling, or undefined when nobody is signed in.
 *
 * With Supabase configured this reads KILN's session cookie. Without it, a
 * sandbox or embedded process acts as the seeded demo user. A production
 * process with neither refuses to serve anyone.
 */
export async function currentSession(): Promise<AppSession | undefined> {
  const environment = config();
  if (environment.supabaseAuth) {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    const user = token ? await findSession(token) : undefined;
    return user && {
      userId: user.id,
      accountId: user.account_id,
      email: user.email,
      name: user.name ?? user.email,
      role: user.role,
      mode: "supabase",
    };
  }
  if (!environment.sandbox && !environment.embeddedDatabase) {
    throw new Error("Sign-in is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY.");
  }
  offlineSession ??= loadOfflineSession();
  return offlineSession;
}

/** For pages. API routes are wrapped in `signedIn`, which answers 401 first. */
export async function requireSession(): Promise<AppSession> {
  return (await currentSession()) ?? redirect("/login");
}

/** The seeded owner is the local operator; a real customer never is. */
export function isOperator(session: AppSession): boolean {
  return session.role === "admin" || (session.mode === "offline" && session.role === "owner");
}

export async function requireOperatorSession(): Promise<AppSession> {
  const session = await requireSession();
  if (!isOperator(session)) {
    throw new SessionAccessError("operator_required", "Operator access required.");
  }
  return session;
}

export async function requireOwnerSession(): Promise<AppSession> {
  return assertOwnerSession(await requireSession());
}

export async function withSessionAccount<T>(
  fn: (tx: Database, session: AppSession) => Promise<T>,
): Promise<T> {
  const session = await requireSession();
  const db = await getDb();
  return withAccount(db, session.accountId, (tx) => fn(tx, session));
}
