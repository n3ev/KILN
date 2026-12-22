import { createHash, randomBytes } from "node:crypto";
import { asServiceRole, getDb, rowsOf, type Database } from "@kiln/db";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { VerifiedIdentity } from "./supabase";

/**
 * KILN's own browser sessions, issued once Supabase has verified someone.
 *
 * Everything here runs as the service role because no tenant is known yet.
 * Callers get back an identity and must use withAccount from then on.
 */

export const SESSION_COOKIE = "kiln_session";
export const SESSION_SECONDS = 30 * 24 * 60 * 60;

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

const SessionUser = z.object({
  id: z.string().uuid(),
  account_id: z.string().uuid(),
  email: z.string().email(),
  name: z.string().nullable(),
  role: z.enum(["owner", "member", "admin"]),
});
export type SessionUser = z.infer<typeof SessionUser>;

export class IdentityConflict extends Error {
  constructor() {
    super("This email already belongs to a different sign-in. Contact support to reconnect it.");
    this.name = "IdentityConflict";
  }
}

async function audit(tx: Database, user: { id: string; accountId: string }, action: string): Promise<void> {
  await tx.execute(sql`
    INSERT INTO audit_log (account_id, actor, action, subject_type, subject_id)
    VALUES (${user.accountId}, ${`user:${user.id}`}, ${action}, 'user', ${user.id})
  `);
}

/** Finds the user behind a verified identity, creating their account on first sign-in. */
async function resolveUser(tx: Database, identity: VerifiedIdentity): Promise<{ id: string; accountId: string }> {
  // Two tabs finishing sign-up together must end with one account.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`auth:${identity.email}`}))`);

  const known = rowsOf<{ id: string; account_id: string }>(await tx.execute(sql`
    SELECT id, account_id FROM users WHERE auth_uid = ${identity.authUid}
  `))[0];
  if (known) return { id: known.id, accountId: known.account_id };

  const sameEmail = rowsOf<{ id: string; account_id: string; auth_uid: string | null }>(await tx.execute(sql`
    SELECT id, account_id, auth_uid FROM users WHERE lower(email) = ${identity.email}
  `))[0];
  if (sameEmail) {
    if (sameEmail.auth_uid) throw new IdentityConflict();
    // An invited member signing in for the first time. Supabase has just
    // verified the address, so claiming the row is safe.
    await tx.execute(sql`UPDATE users SET auth_uid = ${identity.authUid} WHERE id = ${sameEmail.id}`);
    return { id: sameEmail.id, accountId: sameEmail.account_id };
  }

  const label = identity.name ?? identity.email.split("@")[0] ?? "New";
  const account = rowsOf<{ id: string }>(await tx.execute(sql`
    INSERT INTO accounts (name) VALUES (${`${label}'s account`}) RETURNING id
  `))[0];
  if (!account) throw new Error("account insert returned no row");
  const user = rowsOf<{ id: string }>(await tx.execute(sql`
    INSERT INTO users (account_id, email, name, role, auth_uid)
    VALUES (${account.id}, ${identity.email}, ${identity.name ?? null}, 'owner', ${identity.authUid})
    RETURNING id
  `))[0];
  if (!user) throw new Error("user insert returned no row");
  const created = { id: user.id, accountId: account.id };
  await audit(tx, created, "account.created");
  return created;
}

/** Returns the raw token for the cookie. Only its hash is stored. */
export async function startSession(identity: VerifiedIdentity): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1_000).toISOString();
  await asServiceRole(await getDb(), async (tx) => {
    const user = await resolveUser(tx, identity);
    await tx.execute(sql`DELETE FROM web_sessions WHERE user_id = ${user.id} AND expires_at <= now()`);
    await tx.execute(sql`
      INSERT INTO web_sessions (user_id, token_hash, expires_at)
      VALUES (${user.id}, ${sha256(token)}, ${expiresAt}::timestamptz)
    `);
    await audit(tx, user, "auth.signed_in");
  });
  return token;
}

export async function findSession(token: string): Promise<SessionUser | undefined> {
  return asServiceRole(await getDb(), async (tx) => {
    const row = rowsOf<unknown>(await tx.execute(sql`
      SELECT u.id, u.account_id, u.email, u.name, u.role
      FROM web_sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ${sha256(token)} AND s.expires_at > now()
    `))[0];
    return SessionUser.safeParse(row).data;
  });
}

export async function endSession(token: string): Promise<void> {
  await asServiceRole(await getDb(), async (tx) => {
    await tx.execute(sql`DELETE FROM web_sessions WHERE token_hash = ${sha256(token)}`);
  });
}

/**
 * `send` limits protect inboxes; `verify` limits stop a six-digit code being
 * guessed. Supabase has its own limits, but sees every customer as one IP.
 */
const LIMITS = {
  send: { perEmail: 5, perIp: 20, minutes: 60 },
  verify: { perEmail: 10, perIp: 40, minutes: 15 },
} as const;

/** Records an attempt. False means the caller must refuse it. */
export async function allowAttempt(kind: keyof typeof LIMITS, email: string, ip: string): Promise<boolean> {
  const limit = LIMITS[kind];
  const emailHash = sha256(email);
  return asServiceRole(await getDb(), async (tx) => {
    // Serialised per address, so parallel guesses cannot all read the same count.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`auth-attempt:${kind}:${emailHash}`}))`);
    await tx.execute(sql`DELETE FROM auth_attempts WHERE created_at < now() - interval '1 day'`);
    const counts = rowsOf<{ by_email: number | string; by_ip: number | string }>(await tx.execute(sql`
      SELECT count(*) FILTER (WHERE email_hash = ${emailHash}) AS by_email,
        count(*) FILTER (WHERE ip = ${ip}) AS by_ip
      FROM auth_attempts
      WHERE kind = ${kind} AND (email_hash = ${emailHash} OR ip = ${ip})
        AND created_at > now() - (${limit.minutes} * interval '1 minute')
    `))[0];
    if (Number(counts?.by_email ?? 0) >= limit.perEmail || Number(counts?.by_ip ?? 0) >= limit.perIp) return false;
    await tx.execute(sql`INSERT INTO auth_attempts (kind, email_hash, ip) VALUES (${kind}, ${emailHash}, ${ip})`);
    return true;
  });
}
