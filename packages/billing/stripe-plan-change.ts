import { z } from "zod";
import { priceForInterval } from "./pricing.js";
import { StripeRequestError, type StripeClient } from "./stripe-client.js";
import type { PlanChangeInput } from "./types.js";

const Anything = z.object({ id: z.string() });
const Subscription = z.object({
  items: z.object({
    data: z.array(z.object({
      id: z.string(),
      current_period_end: z.number().int(),
      price: z.object({ id: z.string() }),
    })).length(1),
  }),
  schedule: z.string().nullable(),
  metadata: z.record(z.string()),
});
const Schedule = z.object({ id: z.string(), phases: z.array(z.object({ start_date: z.number().int() })).min(1) });

/** Inline prices on an existing subscription need a product to hang from. */
async function planProduct(stripe: StripeClient, input: PlanChangeInput): Promise<string> {
  const id = `kiln_plan_${input.planId}`;
  try {
    await stripe.post("products", new URLSearchParams({ id, name: `KILN ${input.planName}` }), Anything);
  } catch (error) {
    if (!(error instanceof StripeRequestError) || error.code !== "resource_already_exists") throw error;
  }
  return id;
}

function price(prefix: string, product: string, input: PlanChangeInput): Record<string, string> {
  return {
    [`${prefix}[price_data][currency]`]: "usd",
    [`${prefix}[price_data][product]`]: product,
    [`${prefix}[price_data][unit_amount]`]: String(priceForInterval(input.priceWeeklyCents, input.interval)),
    [`${prefix}[price_data][recurring][interval]`]: input.interval,
  };
}

/**
 * Moves a subscription between plans. KILN's own records change only when the
 * resulting webhook arrives, so a declined card leaves the old plan in place.
 */
export async function changeStripePlan(stripe: StripeClient, input: PlanChangeInput): Promise<void> {
  const path = `subscriptions/${encodeURIComponent(input.subscriptionId)}`;
  const current = await stripe.get(path, Subscription);
  const item = current.items.data[0]!;
  const product = await planProduct(stripe, input);
  // A new choice replaces a downgrade that is still waiting for the period to end.
  if (current.schedule) {
    await stripe.post(`subscription_schedules/${current.schedule}/release`, new URLSearchParams(), Anything);
  }

  if (input.effective === "now") {
    await stripe.post(path, new URLSearchParams({
      "items[0][id]": item.id,
      ...price("items[0]", product, input),
      "metadata[kiln_plan_id]": input.planId,
      cancel_at_period_end: "false",
      proration_behavior: "always_invoice",
      payment_behavior: "error_if_incomplete",
    }), Anything);
    return;
  }

  const schedule = await stripe.post(
    "subscription_schedules",
    new URLSearchParams({ from_subscription: input.subscriptionId }),
    Schedule,
  );
  // Entering a phase copies its metadata onto the subscription, and that update
  // is the webhook which changes the plan here.
  await stripe.post(`subscription_schedules/${schedule.id}`, new URLSearchParams({
    end_behavior: "release",
    "phases[0][start_date]": String(schedule.phases[0]!.start_date),
    "phases[0][end_date]": String(item.current_period_end),
    "phases[0][items][0][price]": item.price.id,
    "phases[0][items][0][quantity]": "1",
    ...price("phases[1][items][0]", product, input),
    "phases[1][items][0][quantity]": "1",
    "phases[1][duration][interval]": input.interval,
    "phases[1][proration_behavior]": "none",
    "phases[1][metadata][kiln_plan_id]": input.planId,
  }), Anything);
}
