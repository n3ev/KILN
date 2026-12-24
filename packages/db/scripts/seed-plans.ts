import { Entitlements, Scope } from "@kiln/contracts";

const BUILD_SCOPES = [...Scope.options];
const PLAYBOOK_IDS = ["physical-shopify", "digital-product", "local-service"];
export const PLANS = [
  {
    name: "Founder", priceWeeklyCents: 19_900,
    entitlements: Entitlements.parse({
      schemaVersion: 1, "ventures.max": 1, "autonomy.max": "guided", "credits.weekly": 50_000,
      "model.tier.max": "standard", "playbooks.allowed": PLAYBOOK_IDS, "scopes.granted": BUILD_SCOPES,
      "support.tier": "community", "handover.included": false, "lane.priority": false,
    }),
  },
  {
    name: "Operator", priceWeeklyCents: 49_900,
    entitlements: Entitlements.parse({
      schemaVersion: 1, "ventures.max": 3, "autonomy.max": "autonomous", "credits.weekly": 200_000,
      "model.tier.max": "deep", "playbooks.allowed": PLAYBOOK_IDS, "scopes.granted": BUILD_SCOPES,
      "support.tier": "priority", "handover.included": true, "lane.priority": false,
    }),
  },
  {
    name: "Studio", priceWeeklyCents: 120_000,
    entitlements: Entitlements.parse({
      schemaVersion: 1, "ventures.max": 10, "autonomy.max": "autonomous", "credits.weekly": 750_000,
      "model.tier.max": "deep", "playbooks.allowed": ["*"], "scopes.granted": BUILD_SCOPES,
      "support.tier": "dedicated", "handover.included": true, "lane.priority": true,
    }),
  },
] as const;
