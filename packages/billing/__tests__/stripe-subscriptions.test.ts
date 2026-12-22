import { describe, expect, it } from "vitest";
import { StripeBillingAdapter } from "../adapters.js";
import { compareSubscriptions } from "../reconcile.js";

interface Call { readonly method: string; readonly path: string; readonly body?: URLSearchParams }

function stripe(answers: (call: Call) => Response | undefined) {
  const calls: Call[] = [];
  const adapter = new StripeBillingAdapter({
    secretKey: "sk_test",
    webhookSecret: "whsec_test",
    fetch: async (url, init) => {
      const call = { method: init?.method ?? "GET", path: String(url).replace("https://api.stripe.com/v1/", ""), body: init?.body as URLSearchParams };
      calls.push(call);
      return answers(call) ?? Response.json({ id: "ok" });
    },
  });
  return { adapter, calls };
}

const change = { subscriptionId: "sub_1", planId: "plan-b", planName: "Operator", priceWeeklyCents: 49_900, interval: "week" } as const;
const subscription = (schedule: string | null) => Response.json({
  items: { data: [{ id: "si_1", current_period_end: 2_000, price: { id: "price_old" } }] },
  schedule,
  metadata: {},
});

describe("Stripe plan changes", () => {
  it("upgrades the existing item at once and charges the difference", async () => {
    const { adapter, calls } = stripe((call) => {
      if (call.method === "GET") return subscription("sub_sched_waiting");
      if (call.path === "products") return Response.json({ error: { message: "exists", code: "resource_already_exists" } }, { status: 400 });
      return undefined;
    });
    await adapter.changePlan({ ...change, effective: "now" });
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "GET subscriptions/sub_1",
      "POST products",
      "POST subscription_schedules/sub_sched_waiting/release",
      "POST subscriptions/sub_1",
    ]);
    expect(Object.fromEntries(calls.at(-1)!.body!)).toMatchObject({
      "items[0][id]": "si_1",
      "items[0][price_data][unit_amount]": "49900",
      "metadata[kiln_plan_id]": "plan-b",
      proration_behavior: "always_invoice",
      payment_behavior: "error_if_incomplete",
    });
  });

  it("downgrades when the paid period ends, leaving the current phase alone", async () => {
    const { adapter, calls } = stripe((call) => {
      if (call.method === "GET") return subscription(null);
      if (call.path === "subscription_schedules") return Response.json({ id: "sub_sched_1", phases: [{ start_date: 1_000 }] });
      return undefined;
    });
    await adapter.changePlan({ ...change, effective: "period_end" });
    expect(calls.at(-1)?.path).toBe("subscription_schedules/sub_sched_1");
    expect(Object.fromEntries(calls.at(-1)!.body!)).toMatchObject({
      end_behavior: "release",
      "phases[0][start_date]": "1000",
      "phases[0][end_date]": "2000",
      "phases[0][items][0][price]": "price_old",
      "phases[1][metadata][kiln_plan_id]": "plan-b",
      "phases[1][proration_behavior]": "none",
    });
    expect(calls.some((call) => call.method === "POST" && call.path === "subscriptions/sub_1")).toBe(false);
  });

  it("does not touch the subscription when the plan's product cannot be created", async () => {
    const { adapter, calls } = stripe((call) =>
      call.method === "GET" ? subscription(null) : Response.json({ error: { message: "no permission" } }, { status: 403 }));
    await expect(adapter.changePlan({ ...change, effective: "now" })).rejects.toThrow("no permission");
    expect(calls).toHaveLength(2);
  });
});

describe("subscription reconciliation", () => {
  it("reads every page and ignores subscriptions that are not KILN's", async () => {
    const row = (id: string, metadata: Record<string, string>) => ({ id, status: "active", created: 1, metadata });
    const { adapter } = stripe((call) => call.path.includes("starting_after=sub_b")
      ? Response.json({ has_more: false, data: [row("sub_c", { kiln_account_id: "a", kiln_plan_id: "p" })] })
      : Response.json({ has_more: true, data: [row("sub_a", { kiln_account_id: "a", kiln_plan_id: "p" }), row("sub_b", {})] }));
    expect((await adapter.listSubscriptions()).map((item) => item.id)).toEqual(["sub_a", "sub_c"]);
  });

  it("reports each kind of drift, and nothing for records that agree", () => {
    const here = (id: string, status = "active", plan_id = "p") => ({ id, status, plan_id, account_id: "acc" });
    const there = (id: string, status = "active", planId = "p") => ({ id, status, planId, createdAt: new Date(0) });
    const drift = compareSubscriptions(
      [here("same"), here("status"), here("plan"), here("gone"), here("ended", "canceled"), here("old", "canceled")],
      [there("same"), there("status", "past_due"), there("plan", "active", "q"), there("extra"), there("ended", "incomplete_expired"), there("dead", "canceled")],
    );
    expect(drift.map((item) => [item.subscriptionId, item.problem])).toEqual([
      ["status", "status"], ["plan", "plan"], ["extra", "missing_here"], ["gone", "missing_in_stripe"],
    ]);
  });
});
