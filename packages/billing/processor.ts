import { asServiceRole, getDb, rowsOf, type Database } from "@kiln/db";
import type { DurableJob, JobHandler } from "@kiln/jobs";
import { sql } from "drizzle-orm";
import { StripeEvent, type StripeEvent as StripeEventValue } from "./types.js";
import { addCredits, grantWeeklyCredits } from "./credits.js";
import { beginGrace, pauseForBilling, restoreAfterPayment } from "./dunning.js";
import { StripeJobPayload } from "./service.js";

function field(object: Record<string, unknown>, key: string): string | undefined {
  const value = object[key];
  return typeof value === "string" && value !== "" ? value : undefined;
}

function seconds(value: unknown): string | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? new Date(value * 1_000).toISOString()
    : undefined;
}

function metadata(object: Record<string, unknown>): Record<string, unknown> {
  const value = object["metadata"];
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function child(value: unknown, key: string | number): unknown {
  return value !== null && typeof value === "object" ? (value as Record<string | number, unknown>)[key] : undefined;
}

/** Newer Stripe API versions moved the period onto subscription items. */
function periodEnd(object: Record<string, unknown>): string | undefined {
  return seconds(object["current_period_end"])
    ?? seconds(child(child(child(object["items"], "data"), 0), "current_period_end"));
}

/** Newer Stripe API versions moved an invoice's subscription under `parent`. */
function invoiceSubscription(object: Record<string, unknown>): string | undefined {
  const nested = child(child(object["parent"], "subscription_details"), "subscription");
  return field(object, "subscription") ?? (typeof nested === "string" ? nested : undefined);
}

const eventTime = (event: StripeEventValue): Date => new Date(event.created * 1_000);

async function applyStanding(
  tx: Database,
  accountId: string,
  status: string,
  event: StripeEventValue,
): Promise<void> {
  if (status === "active" || status === "trialing") {
    await restoreAfterPayment(tx, accountId);
    await grantWeeklyCredits(tx, accountId);
  }
  else if (status === "past_due" || status === "unpaid") await beginGrace(tx, accountId, eventTime(event));
}

async function upsertSubscription(
  tx: Database,
  event: StripeEventValue,
): Promise<string | undefined> {
  const object = event.data.object;
  const meta = metadata(object);
  const accountId = field(meta, "kiln_account_id") ?? field(object, "client_reference_id");
  const planId = field(meta, "kiln_plan_id");
  const checkout = event.type === "checkout.session.completed";
  const subscriptionId = field(object, checkout ? "subscription" : "id");
  const customerId = field(object, "customer");

  if (accountId && customerId) {
    await tx.execute(sql`UPDATE accounts SET stripe_customer_id = ${customerId} WHERE id = ${accountId}`);
  }
  if (!accountId || !planId || !subscriptionId) return accountId;

  // A checkout session's own status describes the session, not the subscription.
  const status = event.type === "customer.subscription.deleted"
    ? "canceled"
    : checkout
      ? field(object, "payment_status") === "unpaid" ? "incomplete" : "active"
      : field(object, "status") ?? "active";

  // Stripe does not promise order. A late event must not undo a newer one.
  const written = rowsOf<{ id: string }>(await tx.execute(sql`
    INSERT INTO subscriptions
      (account_id, plan_id, stripe_subscription_id, status, current_period_end, cancel_at, synced_at)
    VALUES
      (${accountId}, ${planId}, ${subscriptionId}, ${status}, ${periodEnd(object) ?? null},
       ${seconds(object["cancel_at"]) ?? null}, ${eventTime(event).toISOString()})
    ON CONFLICT (stripe_subscription_id) DO UPDATE SET
      plan_id = EXCLUDED.plan_id,
      status = EXCLUDED.status,
      current_period_end = COALESCE(EXCLUDED.current_period_end, subscriptions.current_period_end),
      cancel_at = EXCLUDED.cancel_at,
      synced_at = EXCLUDED.synced_at
    WHERE subscriptions.synced_at IS NULL OR subscriptions.synced_at <= EXCLUDED.synced_at
    RETURNING id
  `));
  if (written.length === 0) return accountId;

  if (status === "canceled") {
    const others = rowsOf<unknown>(await tx.execute(sql`
      SELECT 1 FROM subscriptions WHERE account_id = ${accountId} AND status IN ('active', 'trialing', 'past_due')
      LIMIT 1
    `));
    if (others.length > 0) return accountId;
    // Without a plan the Billing page offers every plan again, so they can return.
    await tx.execute(sql`UPDATE accounts SET plan_id = NULL WHERE id = ${accountId}`);
    await pauseForBilling(tx, accountId, eventTime(event));
    return accountId;
  }
  if (status === "incomplete" || status === "incomplete_expired") return accountId;
  await tx.execute(sql`UPDATE accounts SET plan_id = ${planId} WHERE id = ${accountId}`);
  await applyStanding(tx, accountId, status, event);
  return accountId;
}

async function updateInvoiceState(tx: Database, event: StripeEventValue): Promise<string | undefined> {
  const object = event.data.object;
  const customerId = field(object, "customer");
  const subscriptionId = invoiceSubscription(object);
  const status = event.type === "invoice.paid" ? "active" : "past_due";
  // An invoice without a subscription is a one-off, and says nothing about the plan.
  if (!customerId || !subscriptionId) return undefined;
  const account = rowsOf<{ id: string }>(await tx.execute(sql`
    SELECT id FROM accounts WHERE stripe_customer_id = ${customerId} FOR NO KEY UPDATE
  `))[0];
  if (!account) return undefined;
  const written = rowsOf<{ id: string }>(await tx.execute(sql`
    UPDATE subscriptions SET status = ${status}, synced_at = ${eventTime(event).toISOString()}
    WHERE stripe_subscription_id = ${subscriptionId} AND status <> 'canceled'
      AND (synced_at IS NULL OR synced_at <= ${eventTime(event).toISOString()})
    RETURNING id
  `));
  if (written.length > 0) await applyStanding(tx, account.id, status, event);
  return account.id;
}

/** Bank debits complete the session unpaid and confirm days later, so only `paid` grants. */
async function applyTopUp(tx: Database, event: StripeEventValue): Promise<string | undefined> {
  const object = event.data.object;
  const meta = metadata(object);
  const accountId = field(meta, "kiln_account_id");
  const session = field(object, "id");
  if (!accountId || !session || field(object, "payment_status") !== "paid") return accountId;
  await addCredits(tx, accountId, Number(field(meta, "kiln_credit_micros")), "Credit top-up", { source: "topup", session });
  return accountId;
}

async function applyEvent(tx: Database, event: StripeEventValue): Promise<string | undefined> {
  switch (event.type) {
    case "checkout.session.async_payment_succeeded":
      return field(event.data.object, "mode") === "payment" ? applyTopUp(tx, event) : undefined;
    case "checkout.session.completed":
      return field(event.data.object, "mode") === "payment" ? applyTopUp(tx, event) : upsertSubscription(tx, event);
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return upsertSubscription(tx, event);
    case "invoice.paid":
    case "invoice.payment_failed":
      return updateInvoiceState(tx, event);
    default:
      return undefined;
  }
}

/** Applies one inbox event exactly once; safe to call again after worker retry. */
export async function processStripeEvent(
  eventId: string,
  database?: Database,
): Promise<boolean> {
  const db = database ?? (await getDb());
  try {
    return await asServiceRole(db, async (tx) => {
      const row = rowsOf<{ payload: unknown; status: string }>(
        await tx.execute(sql`SELECT payload, status FROM stripe_events WHERE id = ${eventId} FOR UPDATE`),
      )[0];
      if (!row) throw new Error(`Stripe event ${eventId} was not found`);
      if (row.status === "processed") return false;
      const event = StripeEvent.parse(row.payload);
      const accountId = await applyEvent(tx, event);
      if (accountId) {
        await tx.execute(sql`
          INSERT INTO audit_log (account_id, actor, action, subject_type, subject_id, metadata)
          VALUES (${accountId}, 'system', ${`billing.${event.type}`}, 'stripe_event', ${event.id}, '{}'::jsonb)
        `);
      }
      await tx.execute(sql`
        UPDATE stripe_events SET status = 'processed', processed_at = now(), last_error = NULL
        WHERE id = ${event.id}
      `);
      return true;
    });
  } catch (error) {
    await asServiceRole(db, async (tx) => {
      const body = JSON.stringify({ message: error instanceof Error ? error.message : String(error) });
      await tx.execute(sql`UPDATE stripe_events SET status = 'failed', last_error = ${body}::jsonb WHERE id = ${eventId}`);
    });
    throw error;
  }
}

export function stripeEventJobHandler(
  database?: Database,
): JobHandler {
  return async (job: DurableJob) => {
    const payload = StripeJobPayload.parse(job.payload);
    await processStripeEvent(payload.eventId, database);
  };
}

