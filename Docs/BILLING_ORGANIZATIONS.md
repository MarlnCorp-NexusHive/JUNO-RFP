# Billing an organization

The backend grants access to a workspace tenant ID, not to an email, payer, session, or organization name. The marketing site can still sell an unbound subscription. A Stripe success redirect, Netlify registration, quote request, or user profile change cannot activate a plan.

## Configuration

- Both services: configure six distinct recurring Stripe price IDs (`STRIPE_PRICE_{TEAM,PRO,ENT}_{MONTHLY,ANNUAL}`), all in the same Stripe account and mode. Configure the same `JUNO_BILLING_BRIDGE_SECRET` on both (at least 32 characters of cryptographically random secret). Do not expose it in browser or build-time public variables.
- Netlify functions: `STRIPE_SECRET_KEY` with Checkout Session write and price read; `STRIPE_WEBHOOK_SECRET`; `JUNO_BILLING_BACKEND_URL` set to the HTTPS backend origin. Set the normal canonical Netlify site URL for redirects.
- Backend: a separate `STRIPE_SECRET_KEY` with subscription/invoice read and Checkout Session read/expire permissions; `JUNO_BILLING_SITE_URL` set to the HTTPS Netlify site origin; a distinct random `JUNO_CUSTOM_PROVISIONING_TOKEN` (at least 32 characters; operators only). Isolate test and live environments, including ledgers and secrets. Never enable production billing credentials in untrusted deploy previews.
- Backend persistence: `JUNO_SUBSCRIPTION_LEDGER_PATH=/var/data/subscription-ledger.json` on a backed-up persistent disk. By default the file lives beside the trial DB. Run **one backend process**: the JSON transactions and per-subscription reconciliation queue are process-local. For replicas, use a shared transactional database and distributed subscription serialization first.
- Point Stripe webhooks at `https://YOUR-SITE/api/stripe-webhook`. Subscribe to `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`, `invoice.paid`, and `invoice.payment_failed`. Configure redelivery/alerting for failed events. Do not ignore a persistent `503`: it means the authoritative read/write did not complete.

## Checkout and activation

In **Settings → Plan & billing**, a signed-in proposal manager, owner, admin or administrator may start the organization's first subscription. The server independently checks the authenticated role and tenant. Demo and walkthrough accounts cannot purchase. Paid customers contact `contact@marlncorp.com` to change or cancel their existing agreement; the operator updates the existing Stripe subscription or Custom contract. An inactive ledger record also requires operator assistance (for example to recover an overdue invoice).

The ledger holds a checkout attempt before contacting the payment service. Retries reuse it; selecting a different plan or billing period first expires the existing open Stripe session. A completed session awaiting reconciliation cannot start another checkout. When a request had an unknown outcome and its Stripe idempotency window is no longer safe, verify the existing payment/session with Stripe before resolving the attempt. Never clear a pending attempt simply to allow another charge.

1. A signed-in workspace client can POST `/billing/checkout` **to the backend** with `Authorization: Bearer <workspace-session>` and JSON such as `{"plan":"professional","period":"monthly","paymentMethod":"stripe"}`. Use the returned Stripe `url`. Tenant identity comes from the authenticated backend session. It is passed to the existing Netlify checkout as a server-signed binding, never as a user-selectable tenant. `team`, `professional` and `enterprise_pro` accept monthly or annual prices. Marketing aliases `pro` and `ent` remain supported. `custom` is not a Stripe SKU.
2. The public website uses `/api/checkout` without a workspace session. For an existing **unbound** sale, an authorized operator independently verifies the tenant and the specific Stripe subscription (e.g. the signed order), then calls backend `PUT /billing/admin/stripe-binding` with `Authorization: Bearer <JUNO_CUSTOM_PROVISIONING_TOKEN>` and `{"tenantId":"t_…","subscriptionId":"sub_…"}`. Never infer ownership from a matching email or company name. It is safe to repeat and cannot transfer an already-linked subscription.
3. Signed Stripe notifications trigger a fresh, serialized backend read of the subscription, its actual item price, and latest invoice. A grant requires one configured item, an active, unpaused subscription, a paid latest invoice, and an unexpired billing period. Inactive, unpaid, unrecognized-price, mixed-item, paused and canceled subscriptions do not grant paid access. Scheduled cancellation retains access until the paid period ends. A duplicate or delayed event re-reads current state; failed reads return a retryable error. No login or open browser is needed.
4. The ledger keeps inactive records so canceled subscribers do not silently revert to a free trial. A second independent active subscription is not revoked by a cancellation of the first; the highest active tier wins. To resynchronize a known subscription (including after a price configuration correction), repeat the operator binding with the original tenant.

## Contracted Custom plans

After verifying the signed contract and tenant ID, call backend `PUT /billing/admin/custom` with the operator bearer and, for example:

```json
{"tenantId":"t_example_…","status":"active","features":["customReports","crmIntegration"],"limits":{"maxWorkspaces":8,"aiMonthlyLimit":5000},"expiresAt":"2028-01-01T00:00:00Z"}
```

This replaces that tenant's Custom grant. `expiresAt` may be omitted for an open-ended contract. Only catalog features and nonnegative integer catalog limits are accepted (see `juno-backend/planPolicy.js`). Revoke with `{"tenantId":"t_example_…","status":"inactive"}`. An independent paid Stripe subscription can still grant its own tier. A workspace bearer or Netlify bridge credential cannot authorize Custom provisioning.

## Operational limits

- Public checkout does not establish an organization or create workspace users. An expired user unable to authenticate can use the public sale + verified operator binding path. The current marketing checkout does not call the authenticated backend route.
- Webhook-driven, not a continuous Stripe poll. Investigate failed delivery; the stored period end bounds stale Stripe access. Disputes/refunds that leave the subscription active and latest invoice paid do not themselves cancel the subscription. Explicitly cancel/pause the subscription if the contract ends.
- There is no provider-side implementation for Custom quote approval, automated customer migration, operator dashboard, or multi-replica ledger. Keep an external operator audit trail; limit and rotate the provisioning token. Bridge secret rotation invalidates signatures for not-yet-linked sessions; bind affected verified purchases manually. Existing links remain valid.
- Back up and restore the tenant DB **together with** the ledger. Treat subscription IDs and billing records as private. Data deletion/financial record retention requires an operator policy; do not remove an inactive row to revoke access.
- Local tests mock Stripe and use a temporary ledger. Before release, exercise a real test-mode checkout, invoice retry, subscription update, cancellation and Custom provision/revoke against staging. No live Stripe/Netlify change is required to run `node --test tests/billing-subscriptions.test.mjs` in `juno-backend`.
