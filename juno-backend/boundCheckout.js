import { randomUUID } from "node:crypto";
import { checkoutAttempt, getSubscription } from "./subscriptionLedger.js";

const fail = (status, message) => Object.assign(new Error(message), { status });
const same = (a, b) => ["plan", "period", "paymentMethod"].every(k => a[k] === b[k]);
function validatedUrl(value) {
  const u = new URL(value);
  if (u.origin !== "https://checkout.stripe.com" || u.username || u.password) throw fail(502, "invalid_checkout_response");
  return u.href;
}

// Called under the per-tenant lock. Keep one payable session per organization,
// including across restarts or ambiguous network failures.
export async function boundCheckout(id, requested, site, proof) {
  if (getSubscription(id)) throw fail(409, "existing_subscription_contact_support");
  let prior = checkoutAttempt(id);
  if (prior?.sessionId) {
    const url = `https://api.stripe.com/v1/checkout/sessions/${prior.sessionId}`;
    const options = { headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` }, signal: AbortSignal.timeout(12000), redirect: "error" };
    const lookup = await fetch(url, options);
    if (!lookup.ok) throw fail(503, "billing_temporarily_unavailable");
    const s = await lookup.json();
    if (s.id !== prior.sessionId) throw fail(503, "billing_temporarily_unavailable");
    if (s.status === "complete") throw fail(409, "payment_pending_activation");
    if (s.status === "open" && same(prior, requested)) return { url: validatedUrl(s.url) };
    if (s.status === "open") {
      const expired = await fetch(`${url}/expire`, { ...options, method: "POST" });
      if (!expired.ok || (await expired.json()).status !== "expired") throw fail(409, "checkout_state_changed");
    } else if (s.status !== "expired") throw fail(503, "billing_temporarily_unavailable");
    prior = null;
  }
  if (getSubscription(id)) throw fail(409, "existing_subscription_contact_support");
  if (prior && (Date.now() - prior.started > 23 * 3600000 || !prior.key))
    throw fail(409, "checkout_requires_support"); // Unknown outcome after Stripe's idempotency window.
  const a = prior || checkoutAttempt(id, { ...requested, started: Date.now(), key: randomUUID() });
  const response = await fetch(new URL("/api/checkout", site), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(25000),
    headers: { "content-type": "application/json", "x-juno-tenant": id, "x-juno-proof": proof },
    body: JSON.stringify({ plan: a.plan, period: a.period, paymentMethod: a.paymentMethod, idempotencyKey: a.key }),
  });
  const result = await response.json();
  if (!response.ok) {
    // These validations run before contacting Stripe, so another selection is safe.
    if (["not_configured", "unknown_plan", "ambiguous_price", "provider_unavailable"].includes(result.error)) checkoutAttempt(id, null);
    throw fail(503, "billing_temporarily_unavailable");
  }
  if (!/^cs_[A-Za-z0-9_]+$/.test(result.sessionId || "")) throw fail(502, "invalid_checkout_response");
  checkoutAttempt(id, { ...a, sessionId: result.sessionId });
  if (!same(a, requested)) return boundCheckout(id, requested, site, proof);
  if (getSubscription(id)) throw fail(409, "existing_subscription_contact_support");
  return { url: validatedUrl(result.url) };
}
