# Getting KILN's accounts and keys

Do these in order. **Steps 1–4 work today.** Steps 5–8 are for features that
aren't built yet: the code doesn't read those keys, so don't pay for them until
that work starts.

| # | Account | Used for | Cost to start | Works today? |
|---|---|---|---|---|
| 1 | DeepSeek | The AI that does the building | Prepaid, a few dollars | Yes |
| 2 | Stripe | Taking payments | Free, then a fee per payment | Yes |
| 3 | Resend | Sending login codes | Free: 3,000 emails a month, 100 a day | Yes, through Supabase |
| 4 | Supabase | Customer login | Free, or $25 a month | Yes |
| 5 | Brave Search | Real market research | $5 credit a month, then $5 per 1,000 searches; needs a card | Not yet |
| 6 | fal.ai | Product and brand images | Prepaid, roughly 1–5 cents an image | Not yet |
| 7 | Shopify Partners | Creating stores | Free, including test stores | Not yet |
| 8 | Cloudflare | Buying domains | Free account; about $10 a year per .com | Not yet |

Prices and button names come from search results on 22 December 2026. The
provider pages couldn't be opened directly, so check the price before you pay.

## Where keys go

1. In the KILN folder on your computer, copy `.env.example` to a file named `.env`.
2. Paste each key after its name, with no spaces: `STRIPE_SECRET_KEY=sk_test_...`
   If the line starts with `#`, delete the `#`.
3. Restart KILN (`pnpm dev`).

Git ignores `.env`. Never paste a key into a chat, a commit or a screenshot. Most
sites show a key only once, so save it in a password manager.

Leave `KILN_SANDBOX=1` as it is. It keeps stores, domains and orders simulated.
It does not affect DeepSeek or Stripe: those go live as soon as their key is set.

## 1. DeepSeek (AI)

1. Sign up at <https://platform.deepseek.com>.
2. Open **Top up** and add a small amount, such as $5.
3. Open **API keys**, create a key named `kiln`, and copy it.
4. Set:

```
DEEPSEEK_API_KEY=your key
MODEL_PROVIDER=deepseek
MODEL_FALLBACK_ORDER=deepseek
DEEPSEEK_DEFAULT_MODEL=deepseek-flash
DEEPSEEK_MODEL_FAST=deepseek-flash
DEEPSEEK_MODEL_DEEP=deepseek-v4-pro
```

Listed prices per million tokens, off-peak to peak: Flash $0.15–0.30 in and
$0.60–1.20 out; Pro $0.66–1.32 in and $1.98–3.96 out.

KILN's cost tracking assumes $0.27 in and $1.10 out for every DeepSeek model, so
it under-counts Pro. Correct that in `packages/model-gateway/providers/index.ts`
before charging customers. Kimi also works (`KIMI_*`), but you only need one.

## 2. Stripe (payments)

If you already have a Stripe account, skip to step 2. Start with test keys, which
can't move real money.

1. Sign up at <https://dashboard.stripe.com/register>.
2. Switch to **Test mode** or a **Sandbox** using the account menu.
3. Open **Developers → API keys**. Reveal the **Secret key** (`sk_test_...`) and
   copy it to `STRIPE_SECRET_KEY`.
4. Open **Settings → Tax** and enter your business address. KILN asks Stripe to
   work out tax, and checkout can fail without this.
5. Open **Settings → Billing → Customer portal** and save it once, so "Manage
   billing" works.
6. Tell Stripe where to report payments:
   - **On your computer:** install the Stripe CLI, run
     `stripe listen --forward-to localhost:3000/api/stripe/webhook`, and copy the
     `whsec_...` it prints to `STRIPE_WEBHOOK_SECRET`.
   - **On a live site:** open **Workbench → Webhooks → Add destination**. Enter
     `https://YOUR-DOMAIN/api/stripe/webhook` and choose the events below. Then
     reveal the signing secret and copy it to `STRIPE_WEBHOOK_SECRET`.

```
checkout.session.completed
checkout.session.async_payment_succeeded
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
invoice.paid
invoice.payment_failed
```

To try it, choose a plan and pay with card `4242 4242 4242 4242`, any future date
and any CVC. You don't create products in Stripe; KILN sends the prices.

For real payments, finish Stripe's business verification. Then repeat steps 3–6
in live mode, which has different keys. Stripe's standard US card fee is about
2.9% + 30¢, and subscriptions and tax cost a little extra.

## 3. Resend (email)

This comes before Supabase because new free Supabase projects can't change their
login email while using Supabase's own mail service, which also sends only 2
emails an hour. You need a domain you own.

1. Sign up at <https://resend.com/signup>.
2. Open **Domains → Add domain** and enter a subdomain, such as `mail.yourdomain.com`.
3. Copy the DNS records it shows into the site where you bought the domain, then
   click **Verify DNS Records**. It usually takes minutes, but can take 72 hours.
4. Open **API keys → Create API Key**, name it `kiln`, choose **Sending access**,
   and copy it to `RESEND_API_KEY`. You also need it in the next section.
5. Set `EMAIL_FROM="KILN <hello@mail.yourdomain.com>"`, including the quotes.

KILN itself doesn't send email yet. For now this key only does work inside Supabase.

## 4. Supabase (login)

1. Sign up at <https://supabase.com/dashboard> and click **New project**. Save the
   database password.
2. Click **Connect** at the top. Copy the project URL to `SUPABASE_URL` and the
   publishable key (`sb_publishable_...`) to `SUPABASE_ANON_KEY`. If login rejects
   that key, use the older `anon` key from **Settings → API Keys**.
3. Open **Authentication → URL Configuration**. Set the site URL to KILN's address
   and add `http://localhost:3000/api/auth/callback` as a redirect URL. Add the
   same path on your real domain when you have one.
4. Open the **SMTP** settings under **Authentication** and turn on custom SMTP:
   host `smtp.resend.com`, port `465`, username `resend`, password = your Resend
   key, sender = the address from the last section.
5. Open **Authentication → Email Templates**. In both **Magic link** and
   **Confirm sign up**, replace the link with `{{ .Token }}`, so people get a code.

Once both values are set, the demo login turns off. Free projects pause after a
week without use, so move to Pro ($25 a month) before you have customers.

"Continue with Google" is optional. It needs Google turned on under
**Authentication → Providers**.

## 5. Brave Search (not used yet)

1. Sign up at <https://api-dashboard.search.brave.com/register>.
2. Open **Plans** and choose **Search**. Set a spending limit if it offers one.
3. Open **API keys**, create one, and copy it to `SEARCH_API_KEY`.

## 6. fal.ai (not used yet)

1. Sign up at <https://fal.ai/login> and add a small amount of credit in billing.
2. Open <https://fal.ai/dashboard/keys>, click **Create Key**, choose the **API**
   permission, and copy it to `IMAGE_API_KEY`.

## 7. Shopify Partners (not used yet)

1. Join at <https://www.shopify.com/partners>.
2. Open the **Dev Dashboard → Apps → Create app** and name it `KILN`.
3. In the app's **Settings**, copy the Client ID to `SHOPIFY_APP_KEY` and the
   Client secret to `SHOPIFY_APP_SECRET`.
4. Under **Organization settings → Users → Security → Partner API clients**, add a
   client and copy its token to `SHOPIFY_PARTNER_TOKEN`. Older accounts have this
   under **Settings → Partner API clients**.

Test stores are free. A store that takes real orders needs a paid Shopify plan.

## 8. Cloudflare (not used yet)

1. Sign up at <https://dash.cloudflare.com/sign-up>.
2. Add a payment method and a default registrant contact (the domain's legal owner).
3. Open **Manage Account → Account API Tokens → Create Token**. Give it Registrar
   write permission and copy it to `CLOUDFLARE_API_TOKEN`.

This key can spend your money on domains, so create it last. Cloudflare's
domain-buying API is in beta. You don't need Namecheap as well.

## Before real customers

Keys alone won't make KILN ready to launch. It also needs hosting, a hosted
Postgres database (`DATABASE_URL`), and the key-management service that protects
customers' credentials. That last part isn't built, and KILN refuses to store
credentials in production without it.
