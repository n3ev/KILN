import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { config } from "@kiln/config";
import { z } from "zod";
import { priceForInterval } from "./pricing.js";
import { StripeClient } from "./stripe-client.js";
import { changeStripePlan } from "./stripe-plan-change.js";
import { StripeEvent, type BillingAdapter, type CheckoutInput, type CheckoutResult, type PlanChangeInput, type PortalInput, type RemoteSubscription, type TopUpInput } from "./types.js";

const SubscriptionPage = z.object({
  has_more: z.boolean(),
  data: z.array(z.object({ id: z.string(), status: z.string(), created: z.number(), metadata: z.record(z.string()) })),
});
const SessionResponse = z.object({ id: z.string().min(1), url: z.string().url().nullable().optional() });

function stableId(prefix: string, value: unknown): string {
  return `${prefix}_${createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24)}`;
}

function parseSignature(signature: string): { timestamp: string; signatures: string[] } {
  const fields = signature.split(",").map((part) => part.trim().split("=", 2));
  const timestamp = fields.find(([key]) => key === "t")?.[1];
  const signatures = fields.filter(([key]) => key === "v1").flatMap(([, value]) => value ? [value] : []);
  if (!timestamp || signatures.length === 0) throw new Error("Malformed Stripe-Signature header");
  return { timestamp, signatures };
}

function verifyHmac(rawBody: string, signature: string, secret: string, toleranceSeconds: number): void {
  if (!secret) throw new Error("Stripe webhook secret is not configured");
  const parsed = parseSignature(signature);
  const age = Math.abs(Math.floor(Date.now() / 1_000) - Number(parsed.timestamp));
  if (!Number.isFinite(age) || age > toleranceSeconds) throw new Error("Stripe webhook timestamp is outside tolerance");
  const expected = createHmac("sha256", secret).update(`${parsed.timestamp}.${rawBody}`).digest("hex");
  const expectedBytes = Buffer.from(expected, "hex");
  const valid = parsed.signatures.some((candidate) => {
    const actual = Buffer.from(candidate, "hex");
    return actual.length === expectedBytes.length && timingSafeEqual(actual, expectedBytes);
  });
  if (!valid) throw new Error("Stripe webhook signature verification failed");
}

export class MockBillingAdapter implements BillingAdapter {
  readonly kind = "mock" as const;
  readonly #secret: string;

  constructor(secret = "kiln-local-webhook-secret") {
    this.#secret = secret;
  }

  async createCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    const id = stableId("cs_test", input);
    return { id, url: `${input.successUrl}?mock_checkout=${id}`, simulated: true };
  }

  async createTopUp(input: TopUpInput): Promise<CheckoutResult> {
    const id = stableId("cs_test", input);
    return { id, url: `${input.successUrl}&mock_checkout=${id}`, simulated: true };
  }

  async changePlan(): Promise<void> {}

  async createPortal(input: PortalInput): Promise<{ url: string; simulated: boolean }> {
    const id = stableId("bps_test", input);
    return { url: `${input.returnUrl}?mock_portal=${id}`, simulated: true };
  }

  verifyWebhook(rawBody: string, signature: string): StripeEvent {
    verifyHmac(rawBody, signature, this.#secret, 300);
    return StripeEvent.parse(JSON.parse(rawBody));
  }

  signWebhook(rawBody: string, timestamp = Math.floor(Date.now() / 1_000)): string {
    const signature = createHmac("sha256", this.#secret).update(`${timestamp}.${rawBody}`).digest("hex");
    return `t=${timestamp},v1=${signature}`;
  }
}

/** Stripe refuses tax and tax-id collection for a known customer unless it may update them. */
function setCustomer(body: URLSearchParams, input: { customerId?: string; customerEmail: string }): void {
  if (!input.customerId) return body.set("customer_email", input.customerEmail);
  body.set("customer", input.customerId);
  body.set("customer_update[address]", "auto");
  body.set("customer_update[name]", "auto");
}

export interface StripeBillingAdapterOptions {
  readonly secretKey: string;
  readonly webhookSecret: string;
  readonly fetch?: typeof globalThis.fetch;
}

export class StripeBillingAdapter implements BillingAdapter {
  readonly kind = "stripe" as const;
  readonly #stripe: StripeClient;
  readonly #webhookSecret: string;

  constructor(options: StripeBillingAdapterOptions) {
    this.#stripe = new StripeClient(options.secretKey, options.fetch);
    this.#webhookSecret = options.webhookSecret;
  }

  async createCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    const body = new URLSearchParams({
      mode: "subscription",
      client_reference_id: input.accountId,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      "metadata[kiln_account_id]": input.accountId,
      "metadata[kiln_plan_id]": input.planId,
      "subscription_data[metadata][kiln_account_id]": input.accountId,
      "subscription_data[metadata][kiln_plan_id]": input.planId,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(priceForInterval(input.priceWeeklyCents, input.interval)),
      "line_items[0][price_data][product_data][name]": `KILN ${input.planName}`,
      "line_items[0][price_data][recurring][interval]": input.interval,
      "automatic_tax[enabled]": "true",
      "tax_id_collection[enabled]": "true",
      allow_promotion_codes: "true",
    });
    setCustomer(body, input);
    const session = await this.#stripe.post("checkout/sessions", body, SessionResponse);
    if (!session.url) throw new Error("Stripe checkout session returned no URL");
    return { id: session.id, url: session.url, simulated: false };
  }

  async createTopUp(input: TopUpInput): Promise<CheckoutResult> {
    const body = new URLSearchParams({
      mode: "payment",
      client_reference_id: input.accountId,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      "metadata[kiln_account_id]": input.accountId,
      "metadata[kiln_credit_micros]": String(input.credits * 1_000),
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(input.priceCents),
      "line_items[0][price_data][product_data][name]": `KILN build credits × ${input.credits.toLocaleString("en-US")}`,
      "automatic_tax[enabled]": "true",
      "tax_id_collection[enabled]": "true",
    });
    setCustomer(body, input);
    const session = await this.#stripe.post("checkout/sessions", body, SessionResponse);
    if (!session.url) throw new Error("Stripe checkout session returned no URL");
    return { id: session.id, url: session.url, simulated: false };
  }

  changePlan(input: PlanChangeInput): Promise<void> {
    return changeStripePlan(this.#stripe, input);
  }

  async listSubscriptions(): Promise<readonly RemoteSubscription[]> {
    const found: RemoteSubscription[] = [];
    for (let after = ""; ;) {
      const page = await this.#stripe.get(
        `subscriptions?status=all&limit=100${after ? `&starting_after=${after}` : ""}`,
        SubscriptionPage,
      );
      for (const item of page.data) {
        // The Stripe account may sell other things; only KILN's carry this key.
        if (!item.metadata["kiln_account_id"]) continue;
        found.push({ id: item.id, status: item.status, planId: item.metadata["kiln_plan_id"], createdAt: new Date(item.created * 1_000) });
      }
      const last = page.data.at(-1);
      if (!page.has_more || !last) return found;
      after = last.id;
    }
  }

  async createPortal(input: PortalInput): Promise<{ url: string; simulated: boolean }> {
    const session = await this.#stripe.post(
      "billing_portal/sessions",
      new URLSearchParams({ customer: input.customerId, return_url: input.returnUrl }),
      SessionResponse,
    );
    if (!session.url) throw new Error("Stripe portal session returned no URL");
    return { url: session.url, simulated: false };
  }

  verifyWebhook(rawBody: string, signature: string): StripeEvent {
    verifyHmac(rawBody, signature, this.#webhookSecret, 300);
    return StripeEvent.parse(JSON.parse(rawBody));
  }
}

export function createBillingAdapter(): BillingAdapter {
  const env = config();
  // The mock's webhook secret is in this repository, so outside a sandbox it
  // would let anyone grant themselves a plan.
  if (!env.STRIPE_SECRET_KEY && !env.sandbox) throw new Error("Billing is not configured. Set STRIPE_SECRET_KEY.");
  return env.STRIPE_SECRET_KEY
    ? new StripeBillingAdapter({
        secretKey: env.STRIPE_SECRET_KEY,
        webhookSecret: env.STRIPE_WEBHOOK_SECRET ?? "",
      })
    : new MockBillingAdapter();
}

