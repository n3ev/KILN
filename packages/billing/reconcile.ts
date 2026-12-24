import { asServiceRole, getDb, rowsOf, type Database } from "@kiln/db";
import { logger } from "@kiln/observability";
import { sql } from "drizzle-orm";
import { createBillingAdapter } from "./adapters.js";
import type { BillingAdapter, RemoteSubscription } from "./types.js";

/** Both sides are read seconds apart, so a webhook in flight looks like drift. */
const IN_FLIGHT_MS = 15 * 60 * 1_000;

export interface SubscriptionDrift {
  readonly subscriptionId: string;
  readonly accountId?: string;
  readonly problem: "missing_here" | "missing_in_stripe" | "status" | "plan";
  readonly here?: string;
  readonly stripe?: string;
}

interface LocalRow {
  id: string;
  account_id: string;
  plan_id: string;
  status: string;
}

const ENDED = new Set(["canceled", "incomplete", "incomplete_expired"]);

export function compareSubscriptions(local: readonly LocalRow[], remote: readonly RemoteSubscription[]): SubscriptionDrift[] {
  const drift: SubscriptionDrift[] = [];
  const known = new Map(local.map((row) => [row.id, row]));
  for (const theirs of remote) {
    const ours = known.get(theirs.id);
    known.delete(theirs.id);
    const base = { subscriptionId: theirs.id, ...(ours ? { accountId: ours.account_id } : {}) };
    if (!ours) {
      if (!ENDED.has(theirs.status)) drift.push({ ...base, problem: "missing_here", stripe: theirs.status });
    } else if (ours.status !== theirs.status && !(ENDED.has(ours.status) && ENDED.has(theirs.status))) {
      drift.push({ ...base, problem: "status", here: ours.status, stripe: theirs.status });
    } else if (theirs.planId !== ours.plan_id && !ENDED.has(theirs.status)) {
      drift.push({ ...base, problem: "plan", here: ours.plan_id, stripe: theirs.planId ?? "none" });
    }
  }
  for (const ours of known.values()) {
    if (!ENDED.has(ours.status)) {
      drift.push({ subscriptionId: ours.id, accountId: ours.account_id, problem: "missing_in_stripe", here: ours.status });
    }
  }
  return drift;
}

/**
 * Compares KILN's subscriptions with Stripe's and reports differences. It never
 * repairs them: drift means an event was lost or mishandled, and overwriting
 * the evidence would hide which.
 */
export async function reconcileSubscriptions(
  adapter: BillingAdapter = createBillingAdapter(),
  database?: Database,
): Promise<readonly SubscriptionDrift[]> {
  if (!adapter.listSubscriptions) return [];
  const startedAt = Date.now();
  const remote = (await adapter.listSubscriptions()).filter((item) => item.createdAt.getTime() < startedAt - IN_FLIGHT_MS);
  const db = database ?? (await getDb());
  return asServiceRole(db, async (tx) => {
    const local = rowsOf<LocalRow>(await tx.execute(sql`
      SELECT stripe_subscription_id AS id, account_id, plan_id, status FROM subscriptions
      WHERE stripe_subscription_id IS NOT NULL
    `));
    const fresh = new Set(rowsOf<{ id: string }>(await tx.execute(sql`
      SELECT stripe_subscription_id AS id FROM subscriptions
      WHERE stripe_subscription_id IS NOT NULL
        AND GREATEST(created_at, synced_at) > ${new Date(startedAt - IN_FLIGHT_MS).toISOString()}
    `)).map((row) => row.id));
    const drift = compareSubscriptions(local, remote).filter((item) => !fresh.has(item.subscriptionId));
    for (const item of drift) {
      logger.error("subscription differs from Stripe", { ...item });
      await tx.execute(sql`
        INSERT INTO audit_log (account_id, actor, action, subject_type, subject_id, metadata)
        VALUES (${item.accountId ?? null}, 'system', 'billing.drift', 'subscription', ${item.subscriptionId}, ${JSON.stringify(item)}::jsonb)
      `);
    }
    return drift;
  });
}
