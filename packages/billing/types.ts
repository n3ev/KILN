import { z } from "zod";

export const BillingInterval = z.enum(["week", "month", "year"]);
export type BillingInterval = z.infer<typeof BillingInterval>;

export const StripeEvent = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  created: z.number().int().nonnegative(),
  livemode: z.boolean(),
  data: z.object({ object: z.record(z.unknown()) }),
});
export type StripeEvent = z.infer<typeof StripeEvent>;

export interface CheckoutInput {
  readonly accountId: string;
  readonly planId: string;
  readonly planName: string;
  readonly priceWeeklyCents: number;
  readonly customerEmail: string;
  readonly customerId?: string;
  readonly interval: BillingInterval;
  readonly successUrl: string;
  readonly cancelUrl: string;
}

export interface TopUpInput {
  readonly accountId: string;
  readonly credits: number;
  readonly priceCents: number;
  readonly customerEmail: string;
  readonly customerId?: string;
  readonly successUrl: string;
  readonly cancelUrl: string;
}

export interface PlanChangeInput {
  readonly subscriptionId: string;
  readonly planId: string;
  readonly planName: string;
  readonly priceWeeklyCents: number;
  readonly interval: BillingInterval;
  /** Upgrades apply and charge at once; downgrades wait for the paid period to end. */
  readonly effective: "now" | "period_end";
}

export interface RemoteSubscription {
  readonly id: string;
  readonly status: string;
  readonly planId?: string;
  readonly createdAt: Date;
}

export interface CheckoutResult {
  readonly id: string;
  readonly url: string;
  readonly simulated: boolean;
}

export interface PortalInput {
  readonly customerId: string;
  readonly returnUrl: string;
}

export interface BillingAdapter {
  readonly kind: "mock" | "stripe";
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  createTopUp(input: TopUpInput): Promise<CheckoutResult>;
  changePlan(input: PlanChangeInput): Promise<void>;
  /** Absent where there is no provider whose records could disagree. */
  listSubscriptions?(): Promise<readonly RemoteSubscription[]>;
  createPortal(input: PortalInput): Promise<{ url: string; simulated: boolean }>;
  verifyWebhook(rawBody: string, signature: string): StripeEvent;
}

