import { asServiceRole, getDb, rowsOf, withAccount, type Database } from "@kiln/db";
import type { JobQueue } from "@kiln/jobs";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { createBillingAdapter } from "./adapters.js";
import { migrateEntitlements } from "@kiln/contracts";
import type { BillingAdapter, BillingInterval, CheckoutResult } from "./types.js";

export interface StartCheckoutInput {
  readonly accountId: string;
  readonly planId: string;
  readonly customerEmail: string;
  readonly interval: BillingInterval;
  readonly successUrl: string;
  readonly cancelUrl: string;
  /** Where a subscriber lands after changing plan, which needs no checkout page. */
  readonly changedUrl: Readonly<Record<"now" | "period_end", string>>;
}

export async function startCheckout(
  input: StartCheckoutInput,
  adapter: BillingAdapter = createBillingAdapter(),
  database?: Database,
): Promise<CheckoutResult> {
  const db = database ?? (await getDb());
  const rows = await withAccount(db, input.accountId, async (tx) =>
    rowsOf<{
      stripe_customer_id: string | null;
      subscription_id: string | null;
      subscription_status: string | null;
      current_price: number | null;
      plan_name: string;
      price_weekly_cents: number;
      entitlements: unknown;
    }>(
      await tx.execute(sql`
        SELECT account.stripe_customer_id, subscription.id AS subscription_id,
               subscription.status AS subscription_status, subscription.price AS current_price,
               plan.name AS plan_name,
               plan.price_weekly_cents, plan.entitlements
        FROM accounts AS account
        CROSS JOIN plans AS plan
        LEFT JOIN LATERAL (
          SELECT stripe_subscription_id AS id, status, held.price_weekly_cents AS price
          FROM subscriptions JOIN plans AS held ON held.id = subscriptions.plan_id
          WHERE account_id = account.id AND stripe_subscription_id IS NOT NULL
            AND status IN ('active', 'trialing', 'past_due', 'unpaid')
          ORDER BY subscriptions.created_at DESC LIMIT 1
        ) AS subscription ON true
        WHERE account.id = ${input.accountId} AND plan.id = ${input.planId} AND plan.active = true
        LIMIT 1
      `),
    ),
  );
  const row = rows[0];
  if (!row) throw new Error("Account or active plan not found");
  migrateEntitlements(row.entitlements);

  // A second checkout would bill for both plans, so a subscriber's existing
  // subscription changes instead.
  if (row.subscription_id) {
    if (row.subscription_status === "past_due" || row.subscription_status === "unpaid") {
      throw new Error("Settle the overdue payment before changing plan");
    }
    const effective = Number(row.price_weekly_cents) > Number(row.current_price) ? "now" : "period_end";
    await adapter.changePlan({
      subscriptionId: row.subscription_id,
      planId: input.planId,
      planName: row.plan_name,
      priceWeeklyCents: Number(row.price_weekly_cents),
      interval: input.interval,
      effective,
    });
    return { id: row.subscription_id, url: input.changedUrl[effective], simulated: adapter.kind === "mock" };
  }

  return adapter.createCheckout({
    accountId: input.accountId,
    planId: input.planId,
    planName: row.plan_name,
    priceWeeklyCents: Number(row.price_weekly_cents),
    customerEmail: input.customerEmail,
    ...(row.stripe_customer_id ? { customerId: row.stripe_customer_id } : {}),
    interval: input.interval,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
  });
}

/** A quarter of a week's credits, at the per-credit price the plan already pays. */
export function topUpOffer(plan: { entitlements: unknown; priceWeeklyCents: number }): { credits: number; priceCents: number } {
  return {
    credits: Math.round(migrateEntitlements(plan.entitlements)["credits.weekly"] / 4),
    priceCents: Math.round(plan.priceWeeklyCents / 4),
  };
}

export async function startTopUp(
  input: { accountId: string; customerEmail: string; successUrl: string; cancelUrl: string },
  adapter: BillingAdapter = createBillingAdapter(),
  database?: Database,
): Promise<CheckoutResult> {
  const db = database ?? (await getDb());
  const row = await withAccount(db, input.accountId, async (tx) =>
    rowsOf<{ stripe_customer_id: string | null; price_weekly_cents: number; entitlements: unknown }>(
      await tx.execute(sql`
        SELECT account.stripe_customer_id, plan.price_weekly_cents, plan.entitlements
        FROM accounts AS account JOIN plans AS plan ON plan.id = account.plan_id
        WHERE account.id = ${input.accountId}
      `),
    )[0],
  );
  if (!row) throw new Error("Choose a plan before topping up");
  const { stripe_customer_id: customerId, ...plan } = row;
  return adapter.createTopUp({
    ...input,
    ...topUpOffer({ entitlements: plan.entitlements, priceWeeklyCents: Number(plan.price_weekly_cents) }),
    ...(customerId ? { customerId } : {}),
  });
}

export async function startCustomerPortal(
  input: { accountId: string; returnUrl: string },
  adapter: BillingAdapter = createBillingAdapter(),
  database?: Database,
): Promise<{ url: string; simulated: boolean }> {
  const db = database ?? (await getDb());
  const rows = await withAccount(db, input.accountId, async (tx) =>
    rowsOf<{ stripe_customer_id: string | null }>(
      await tx.execute(sql`SELECT stripe_customer_id FROM accounts WHERE id = ${input.accountId} LIMIT 1`),
    ),
  );
  const customerId = rows[0]?.stripe_customer_id;
  if (!customerId) {
    if (adapter.kind === "mock") {
      return adapter.createPortal({ customerId: `cus_mock_${input.accountId}`, returnUrl: input.returnUrl });
    }
    throw new Error("The account has no Stripe customer yet");
  }
  return adapter.createPortal({ customerId, returnUrl: input.returnUrl });
}

export interface WebhookReceipt {
  readonly eventId: string;
  readonly replayed: boolean;
  readonly jobId: string;
}

/** Verifies, durably records, then asynchronously dispatches a Stripe event. */
export async function receiveStripeWebhook(
  rawBody: string,
  signature: string,
  queue: JobQueue,
  adapter: BillingAdapter = createBillingAdapter(),
  database?: Database,
): Promise<WebhookReceipt> {
  const event = adapter.verifyWebhook(rawBody, signature);
  const db = database ?? (await getDb());
  const inserted = await asServiceRole(db, async (tx) =>
    rowsOf<{ id: string }>(
      await tx.execute(sql`
        INSERT INTO stripe_events (id, type, payload, livemode, status)
        VALUES (${event.id}, ${event.type}, ${JSON.stringify(event)}::jsonb, ${event.livemode}, 'received')
        ON CONFLICT (id) DO NOTHING
        RETURNING id
      `),
    ),
  );

  // Always enqueue: if a process died after the inbox insert but before this
  // call, provider replay repairs it. The queue key makes this a single job.
  const jobId = await queue.enqueue(
    "billing.stripe-event",
    { eventId: event.id },
    { idempotencyKey: `stripe:${event.id}`, maxAttempts: 8 },
  );
  await asServiceRole(db, async (tx) => {
    await tx.execute(sql`
      UPDATE stripe_events SET status = CASE WHEN status = 'received' THEN 'queued' ELSE status END
      WHERE id = ${event.id}
    `);
  });
  return { eventId: event.id, replayed: inserted.length === 0, jobId };
}

export const StripeJobPayload = z.object({ eventId: z.string().min(1) });

