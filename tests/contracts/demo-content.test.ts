import { describe, expect, it } from "vitest";
import { ARTIFACT_SCHEMAS } from "../../packages/contracts/index.js";
import { DEMO_CONTENT, buildTrading, overlayDemoContent } from "../../packages/db/demo/index.js";
import { synthesize } from "../../packages/model-gateway/synth.js";
import { countWords, slopLint } from "../../packages/quality/index.js";

const now = new Date("2026-08-01T10:00:00.000Z");

describe.each(Object.entries(DEMO_CONTENT))("%s demo content", (playbook, demo) => {
  it.each(["product_catalogue", "strategy_memo", "brand_system"] as const)("overlays a valid %s", (type) => {
    const content = overlayDemoContent(type, demo, "Demo", synthesize(ARTIFACT_SCHEMAS[type], `test:${playbook}`));
    expect(ARTIFACT_SCHEMAS[type].safeParse(content).success).toBe(true);
  });

  it.each(demo.items.map((item) => [item.title, item] as const))("%s meets the copy gate the seed claims it passed", (_title, item) => {
    expect(countWords(item.description)).toBeGreaterThanOrEqual(120);
    const result = slopLint(item.description);
    expect(result.findings.filter(({ severity }) => severity === "block")).toEqual([]);
  });

  it("derives every metric from the orders", () => {
    const { days, orders } = buildTrading(demo, playbook, now);
    expect(days).toHaveLength(90);
    expect(days.at(-1)?.ts).toBe("2026-07-31T00:00:00.000Z");
    expect(days.reduce((total, day) => total + day.orders, 0)).toBe(orders.length);
    expect(days.reduce((total, day) => total + day.grossMicros, 0)).toBe(orders.reduce((total, order) => total + order.grossCents * 10_000, 0));
    expect(buildTrading(demo, playbook, now)).toEqual({ days, orders });
  });
});
