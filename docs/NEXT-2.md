# Where KILN stands, and what to build next

Written 2026-12-23, after the front-end pass. Everything below runs with no API keys.

## What works now

- **Venture dashboard** computes yesterday, 30-day trend, products, funnel and the digest from mirrored readings. See ADR 0006 for why each metric has one source.
- **Artifact library** has filters, a reading view per kind, versions, and a structural diff.
- **Run Theatre** describes each event in plain words. "Show bookkeeping" reveals the rest.
- **Console** shows weekly margin, costly runs by category, cost per archetype, stuck runs and unhealthy connections, for the signed-in account.
- **Marketing page** steps through the Ember & Ash demonstration, built from the same content and arithmetic as the app.
- **Brand tokens** always come from the design engine.
- **Export and handover**: `/settings/data` downloads the account as JSON. `/handover` registers a customer-held key and assembles an encrypted packet.
- **Demo data**: three finished ventures with 90 days of simulated trading. Cogwright's analytics connection is deliberately expired.

## What does not work yet

| Gap | Needs |
|---|---|
| Live model output | A Kimi or DeepSeek key, then `MODEL_PROVIDER` and the model ids |
| Live Shopify, domains, DNS, email, search, images, print-on-demand | A key for each. Every one is simulated today |
| Sign-up and sign-in | Supabase project; `/login` states that authentication is bypassed |
| Real metric ingestion | Connector webhooks and polling. The dashboard reads the right tables, but only the seed fills them |
| Acting on a digest proposal | The proposal is shown; nothing executes it |
| Regenerate an artifact with an instruction | No route. The theatre's instruction bar reaches the Planner only |
| Moving assets at handover | Export and the encrypted packet work. The provider transfers themselves need live connectors |
| Card decline, grace, pause | Dunning is a stub. One e2e test is `fixme` for it |
| Console across all accounts | A staff identity. Row-level security limits it to one account, correctly |
| Rare hydration mismatch on artifact pages | React error 418 on 5 of 304 production page loads run six at a time, all under `/artifacts/[artifactId]`. React redraws and nothing visibly breaks. Cause not found; it is not the relative times, which only the server renders |
| Real recorded builds on the marketing page | A real customer. Do not present the demonstrations as one |

## Suggested order without keys

1. Execute digest proposals through the tool pipeline, with the approval path that spend already uses.
2. Regenerate-with-instruction on an artifact.
3. Dunning and the reconciliation job against the simulated Stripe adapter.

## Checking your work

`pnpm typecheck && pnpm lint && pnpm test && pnpm demo:run`, then `pnpm test:e2e` with `DATABASE_URL`
pointing at a database you can lose: the script resets it. Open the rendered brand previews and the
gallery before updating visual baselines, and read the words in them.
