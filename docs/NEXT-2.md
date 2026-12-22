# Where KILN stands, and what to build next

Written 22 December 2026. Supersedes [NEXT-1.md](./NEXT-1.md), whose steps
are done except a recorded `pnpm bootstrap` on a machine with Docker. [AUDIT-1.md](./AUDIT-1.md) and [HANDOFF-1.md](./HANDOFF-1.md) remain
the detailed record of prompt 1.

Prompt 1 of 5 is built and runs end to end in sandbox mode. Nothing in KILN can
yet touch a real store, domain, inbox, or paying customer.

## What CI was failing on

Only the last step, `pnpm test:e2e`. The workflow never installed Playwright's
browser, so no spec had ever run in CI. Behind that sat a second failure: the
four visual baselines matched only the machine that drew them, because the
fonts named in `packages/ui/tokens.css` were never shipped and each OS
substituted its own. The fonts are now self-hosted, and e2e runs the production
build rather than `next dev`.

## Gaps inside prompt 1's own scope

1. **Brand output is noise in sandbox.** `BrandSystem.tokens` is whatever the
   model returns. The Brand Director's prompt tells it to use `tokens.generate`,
   but nothing makes the artifact carry that tool's output, so the mock fills it
   with random swatches (a "tinted-neutral" palette of saturated reds) and
   typefaces outside the licensed catalogue. The committed brand-preview
   baselines show this. A live model could drift the same way.
2. **Sandbox launch gates check constants.** `sandboxQualityEvidence()` in
   `apps/worker/run-adapter.ts` returns fixed HTML, Lighthouse scores, a test
   transaction and email auth. "Quality cleared" says nothing about what the run
   produced.
3. **A handover packet cannot be collected.** Starting a handover assembles and
   encrypts the packet, but no route returns the envelope to the customer.
4. **There is no sign-in.** Every session is the seeded demo owner, and turning
   sandbox off closes the app.
5. **Nothing schedules the recurring jobs.** Mirror reconciliation, credential
   rotation and escrow have worker handlers that nothing enqueues.
6. **`/console` has no cost or margin view**, and `KEY_PROVIDER=kms` throws.

## Build order

1. Take brand tokens from the design engine by construction, and reject a
   `brand_system` whose tokens it did not produce. No credentials needed.
2. Build a real static site from those tokens inside the run, and measure the
   HTML, link and Lighthouse gates against it.
3. Packet download, so the exit promise in CLAUDE.md §12.2 holds.
4. Supabase Auth. Everything customer-facing waits on it.
5. Prompt 2, one thin live slice first: a digital product sold by Stripe payment
   link on a Vercel-deployed site. It exercises credential leases, egress and
   spend authorisation without needing a Shopify Partner account.

Then the rest of prompt 2, and prompts 3 to 5 as CLAUDE.md §24 describes.
