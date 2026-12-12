// POST /api/checkout {plan, period, paymentMethod?}: creates a Stripe-hosted Checkout Session and returns its URL.
// Card details are entered on Stripe's page, never on this site. Only allow-listed price IDs can be sold.
// Env vars: STRIPE_SECRET_KEY, the STRIPE_PRICE_* IDs (see plans.mjs), optional STRIPE_AUTOMATIC_TAX=true.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  isStubMethod,
  isStripeRoutedMethod,
  normalizePaymentMethodId,
} from "./payments/methods.mjs";

const json = (b, s = 200) =>
  new Response(JSON.stringify(b), {
    status: s,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export default async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return json({ error: "not_configured" }, 503);
  const site = process.env.URL; // set by Netlify to your primary site URL; never trust the Host header
  const origin = req.headers.get("origin");
  const allowed = [site, process.env.DEPLOY_PRIME_URL, process.env.DEPLOY_URL].filter(Boolean);
  if (allowed.length && origin && !allowed.includes(origin)) return json({ error: "origin_not_allowed" }, 403);
  let b;
  try {
    b = await req.json();
  } catch {
    return json({ error: "bad_json" }, 400);
  }

  const paymentMethod = normalizePaymentMethodId(b?.paymentMethod);
  if (isStubMethod(paymentMethod)) {
    return json({ error: "provider_unavailable", provider: paymentMethod }, 503);
  }
  if (!isStripeRoutedMethod(paymentMethod)) {
    return json({ error: "unknown_payment_method", provider: paymentMethod }, 400);
  }

  const tenant = req.headers.get("x-juno-tenant");
  const proof = req.headers.get("x-juno-proof");
  if (tenant !== null || proof !== null) {
    const secret = process.env.JUNO_BILLING_BRIDGE_SECRET || "";
    if (secret.length < 32 || !/^[A-Za-z0-9_-]{1,128}$/.test(tenant || "") || !/^[a-f0-9]{64}$/.test(proof || "")) return json({ error: "invalid_binding" }, 403);
    const expected = createHmac("sha256", secret).update(`checkout-tenant:v1:${tenant}`).digest();
    if (!timingSafeEqual(expected, Buffer.from(proof, "hex"))) return json({ error: "invalid_binding" }, 403);
  }
  const map = {
    team: { monthly: process.env.STRIPE_PRICE_TEAM_MONTHLY, annual: process.env.STRIPE_PRICE_TEAM_ANNUAL },
    professional: { monthly: process.env.STRIPE_PRICE_PRO_MONTHLY, annual: process.env.STRIPE_PRICE_PRO_ANNUAL },
    enterprise_pro: { monthly: process.env.STRIPE_PRICE_ENT_MONTHLY, annual: process.env.STRIPE_PRICE_ENT_ANNUAL },
  };
  const plan = b?.plan === "pro" ? "professional" : b?.plan === "ent" ? "enterprise_pro" : b?.plan;
  const price = typeof plan === "string" && Object.hasOwn(map, plan) && map[plan][b.period];
  if (!["monthly", "annual"].includes(b?.period) || !price || !/^price_[A-Za-z0-9]+$/.test(price)) return json({ error: "unknown_plan" }, 400);
  if (Object.values(map).flatMap(Object.values).filter(id => id === price).length !== 1) return json({ error: "ambiguous_price" }, 503);
  const c = (b && b.customer) || {};
  const clean = (v, n = 100) => String(v || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, n);
  const email = clean(c.email, 200);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: "bad_email" }, 400);
  // Only build redirect URLs from configured site URL or an explicitly allow-listed deploy origin.
  const base = (site || (origin && allowed.includes(origin) ? origin : "")).replace(/\/$/, "");
  if (!base) return json({ error: "site_url_not_configured" }, 500);
  const f = new URLSearchParams({
    mode: "subscription",
    "line_items[0][price]": price,
    "line_items[0][quantity]": "1",
    success_url: `${base}/#checkout-success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/#checkout-cancel`,
    allow_promotion_codes: "true",
    billing_address_collection: "auto",
    "tax_id_collection[enabled]": "true",
    "metadata[plan]": plan,
    "metadata[period]": b.period,
    "metadata[payment_method]": paymentMethod,
  });
  if (email) f.set("customer_email", email);
  const meta = {
    name: clean(`${clean(c.first, 50)} ${clean(c.last, 50)}`),
    organization: clean(c.org),
    title: clean(c.title),
    country: clean(c.country, 60),
    org_type: clean(c.orgtype, 60),
    team_size: clean(c.size, 20),
  };
  for (const [k, v] of Object.entries(meta)) {
    if (v) {
      f.set(`metadata[${k}]`, v);
      f.set(`subscription_data[metadata][${k}]`, v);
    }
  }
  if (tenant) {
    f.set("subscription_data[metadata][juno_tenant]", tenant);
    f.set("subscription_data[metadata][juno_proof]", proof);
  }
  f.set("subscription_data[metadata][plan]", plan);
  f.set("subscription_data[metadata][period]", b.period);
  f.set("subscription_data[metadata][payment_method]", paymentMethod);
  if (meta.organization) {
    f.set(
      "custom_text[submit][message]",
      `Subscription for ${meta.organization}. You can cancel anytime from the billing portal.`,
    );
  }
  if (process.env.STRIPE_AUTOMATIC_TAX === "true") f.set("automatic_tax[enabled]", "true");

  const windowBucket = Math.floor(Date.now() / 60_000);
  const idemSeed =
    clean(b?.idempotencyKey, 80) || `${b.plan}:${b.period}:${paymentMethod}:${email || "anon"}:${windowBucket}`;
  const idempotencyKey = createHash("sha256").update(JSON.stringify([tenant, plan, b.period, paymentMethod, idemSeed])).digest("hex").slice(0, 48);

  const r = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/x-www-form-urlencoded",
      "idempotency-key": idempotencyKey,
    },
    body: f,
  });
  const s = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("stripe checkout error", s.error && s.error.type, s.error && s.error.code);
    return json({ error: "stripe_error" }, 502);
  }
  return json({ url: s.url, paymentMethod, ...(tenant ? { sessionId: s.id } : {}) });
};
export const config = { path: "/api/checkout" };
