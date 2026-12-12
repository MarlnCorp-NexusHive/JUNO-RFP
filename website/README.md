# JunoRFP website, payments and Juno Workspace on Netlify

This folder deploys:
- `/`: the JunoRFP website. It includes the Solutions sections, Pricing with Stripe checkout and the Help Center.
- `/workspace/`: the full JunoRFP and Juno Workspace app.
- `/api/*`: secure server functions for checkout, plan prices, Stripe webhooks and Sage AI.

## 1. Deploy
To use payments and AI, deploy from Git or the Netlify command line, not drag-and-drop.
1. Push this folder to a private GitHub repo.
2. In Netlify, choose **Add new site → Import an existing project** and pick the repo. No build command is needed; Netlify publishes the folder as it is.

## 2. Payment methods (picker)

Checkout and in-app Plan & billing offer these methods (fixed order):

| Method | Status today | Notes |
|---|---|---|
| PayPal | Stub | No checkout adapter; credentials alone do not enable payments |
| Stripe | Live when `STRIPE_SECRET_KEY` is set | Hosted Checkout Session (cards + wallets) |
| Apple Pay | Via Stripe | Enable under Stripe Dashboard → Payment methods |
| Square | Stub | No checkout adapter |
| Stax | Stub | No checkout adapter |
| Visa | Via Stripe | Visa cards on Stripe Checkout |

`GET /api/payment-methods` returns the catalog with live/stub flags (no secrets).
`POST /api/checkout` accepts optional `paymentMethod`. Stripe-routed methods (`stripe`, `apple_pay`, `visa`) create a Checkout Session; stub providers return `503` with `error: provider_unavailable`.

## 3. Set up Stripe
1. Create an account at https://dashboard.stripe.com/register using MARLN Corporation's legal details.
2. Activate payments: go to **Settings → Business** and enter the EIN, business address, a representative's identity details, and a description of what you sell (a SaaS subscription).
3. Add your bank account: go to **Settings → Business → Bank accounts and currencies → Add a bank account**.
   - It must be a business checking account.
   - The account holder name, routing number and account number must match your bank statement.
   - Only an Owner or Admin can add it.
   - Add one account per payout currency.
4. Create products: under **Product catalog**, create three products, each with two recurring prices in USD. Copy each price ID (it starts with `price_`).

   | Product | Monthly price | Annual price (10% off) |
   |---|---|---|
   | JunoRFP Team | $599 / month | $6,468 / year |
   | JunoRFP Professional | $899 / month | $9,708 / year |
   | JunoRFP Enterprise Pro | $1,400 / month | $15,120 / year |

   Once Stripe is connected, the website shows the prices from Stripe, so whatever you charge is what visitors see.
5. Under **Settings → Payments → Payment methods**, turn on cards, Apple Pay, Google Pay, Link and the local methods your customers use. If Adaptive Pricing is offered for your account, turn it on so customers see prices in their local currency.
6. Under **Settings → Billing → Customer portal**, turn on the portal and copy its login link (it starts with `https://billing.stripe.com/`).
7. Optional: turn on **Stripe Tax** to collect sales tax and VAT automatically.

## 4. Add environment variables in Netlify
Go to **Site configuration → Environment variables**:

| Variable | Value |
|---|---|
| `STRIPE_SECRET_KEY` | A **restricted key**. Create it under **Developers → API keys → Create restricted key**, with Checkout Sessions set to Write and Prices set to Read. |
| `STRIPE_PRICE_TEAM_MONTHLY` | `price_...` |
| `STRIPE_PRICE_TEAM_ANNUAL` | `price_...` |
| `STRIPE_PRICE_PRO_MONTHLY` | `price_...` |
| `STRIPE_PRICE_PRO_ANNUAL` | `price_...` |
| `STRIPE_PRICE_ENT_MONTHLY` | `price_...` |
| `STRIPE_PRICE_ENT_ANNUAL` | `price_...` |
| `STRIPE_WEBHOOK_SECRET` | `whsec_...` (from step 5 below) |
| `STRIPE_PORTAL_URL` | Optional: the customer portal link |
| `STRIPE_AUTOMATIC_TAX` | Optional: `true` if Stripe Tax is set up |
| `ADMIN_TOKEN` | Optional operator-only access to historical Netlify AI usage. Public workspaces do not use AI provider keys. |

Start with **test mode** keys (`sk_test_`/`rk_test_`) and test card 4242 4242 4242 4242. Switch to live keys when you're ready.

## 5. Save registrations with Netlify Forms
In Netlify, go to **Forms → Enable form detection**, then redeploy. Every registration is saved as a **registration** submission, including people who don't finish paying. Custom-plan requests are saved separately as **custom-quote** submissions, with the customizations chosen, the systems to connect, the user count and the timeline. That gives you a follow-up list. Under **Forms → Notifications**, add an email alert so you hear about each sign-up.

## 6. Connect the webhook
In Stripe, go to **Developers → Webhooks → Add endpoint**:
- URL: `https://YOUR-SITE/api/stripe-webhook`
- Events: `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, and subscription created, updated, deleted, paused, and resumed.

Copy the signing secret into `STRIPE_WEBHOOK_SECRET`, then redeploy. You can see events under **Netlify → Logs → Functions**.

For the required backend connection, price verification, organization linkage, and operator-only Custom provisioning, see [Billing an organization](../Docs/BILLING_ORGANIZATIONS.md). A public website purchase does not automatically identify a workspace.

## Security built in
- Card details are entered only on the processor’s hosted checkout page (Stripe for live card / Apple Pay / Visa flows). Stripe is certified PCI DSS Level 1, and JunoRFP never sees card numbers.
- Secret keys live in server-side service configuration, never in the website code.
- Checkout only sells the price IDs you configure, and only accepts requests from your own site.
- Webhooks are rejected unless Stripe's signature is valid and less than 5 minutes old.
- HTTPS is enforced with HSTS. A Content Security Policy, frame blocking and other security headers are set in `netlify.toml`.
- In Stripe, turn on two-factor authentication for every user, keep Radar fraud rules on, and give team members the least access they need.

## The sign-up flow
The **Custom** plan has no payment step: **Request a custom plan → Your details → What to tailor → Request sent**. Your team follows up with a scoping call and a quote.

**Pricing → Subscribe → Step 1: Your details → Step 2: Review, payment method, and billing authorization → Step 3: Processor checkout → Welcome page**
- The order summary stays on screen. Visitors can switch plan or billing period at any step, and the annual savings update live.
- On Review they pick PayPal, Stripe, Apple Pay, Square, Stax, or Visa. Stripe-routed methods open Stripe Checkout; stub providers show a clear “not connected” message.
- Their details carry into Stripe checkout and are stored on the Stripe customer and subscription records.
- If they cancel on Stripe, their details are kept in this browser and "Return to checkout" picks up where they left off.
- If Stripe isn't connected yet, the registration is still saved and the visitor is told your team will email a secure payment link.

## Public sample workspace
The static workspace stores sample data in the browser. Local rule-based tools and exports remain available; email, AI allowances, top-ups, budgets and plan switches here are simulations. Do not enter customer records. The public Copilot endpoint cannot spend provider tokens, even if a key or legacy access code is configured. Only the authenticated JUNO backend runs billed AI. Historical `/api/ai-usage` reads (including single-workspace reads) require an operator `Authorization: Bearer <ADMIN_TOKEN>`; never put that token in a client.

## Privacy, cookies and consent
- **Cookie banner:** shown on the first visit, with equally prominent **Accept all** and **Reject all** buttons. The choice is stored for 12 months, and the footer's "Cookie settings" link reopens the banner. A Global Privacy Control signal from the browser counts as "Reject all".
- **Adding analytics later:** load it only after consent, for example:
  `document.addEventListener('juno-consent', e => { if (e.detail.analytics) loadAnalytics(); }); if (window.junoConsent?.analytics) loadAnalytics();`
- **Pages:** the Privacy Statement (`#privacy`) and Cookie Policy (`#cookies`) cover GDPR and UK GDPR, CCPA/CPRA and other US state laws, PIPEDA and Quebec Law 25, Saudi Arabia's PDPL and the UAE's data protection law. Both state that MARLN does not sell or share personal information.
- **Fonts:** self-hosted in `assets/fonts`, so no visitor IP addresses go to Google before consent.
- **In the app:** Settings → Privacy & data has the no-sale statement, links to both policies, a download of the workspace's data, and a way to request access, correction or deletion. The sidebar footer also links to the policies.
- **Before launch:** have a lawyer review both policies. Add MARLN's registered address. If you serve EU or UK customers without an office there, appoint an EU or UK representative (GDPR Article 27).

© 2026 MARLN Corporation. All rights reserved.
