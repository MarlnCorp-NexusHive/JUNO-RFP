// POST /api/stripe-webhook: Stripe calls this after payments. The signature is verified before anything is trusted.
// Env var: STRIPE_WEBHOOK_SECRET (whsec_..., from Stripe Dashboard > Developers > Webhooks).
import { createHmac, timingSafeEqual } from "node:crypto";

const TOLERANCE = 300; // seconds
const HEX_RE = /^[0-9a-f]+$/i;

function verify(payload, header, secret) {
  if (!header || !secret) return false;
  const parts = header.split(",").map((x) => x.trim());
  const t = Number((parts.find((x) => x.startsWith("t=")) || "").slice(2));
  const sigs = parts.filter((x) => x.startsWith("v1=")).map((x) => x.slice(3).trim());
  if (!Number.isFinite(t) || !t || !sigs.length || Math.abs(Date.now() / 1000 - t) > TOLERANCE) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${payload}`, "utf8").digest("hex");
  const e = Buffer.from(expected, "hex");
  return sigs.some((s) => {
    if (!HEX_RE.test(s) || s.length % 2 !== 0) return false;
    const b = Buffer.from(s, "hex");
    return b.length === e.length && timingSafeEqual(b, e);
  });
}

export default async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  const payload = await req.text();
  if (!verify(payload, req.headers.get("stripe-signature"), process.env.STRIPE_WEBHOOK_SECRET)) {
    return new Response("invalid signature", { status: 400 });
  }
  let evt;
  try {
    evt = JSON.parse(payload);
  } catch {
    return new Response("invalid json", { status: 400 });
  }
  const o = evt?.data?.object;
  if (!evt?.type || !o || typeof o !== "object") {
    return new Response("invalid event payload", { status: 400 });
  }

  // Notifications only trigger reconciliation. The backend reads the CURRENT
  // subscription and price from Stripe, not status/plan from the event payload.
  let subscription;
  if (evt.type.startsWith("customer.subscription.")) subscription = o.id;
  else if (evt.type.startsWith("checkout.session.")) subscription = o.subscription;
  else if (evt.type.startsWith("invoice.")) subscription = o.parent?.subscription_details?.subscription ?? o.subscription;
  if (subscription) {
    const id = typeof subscription === "string" ? subscription : subscription.id;
    if (!/^sub_[A-Za-z0-9]+$/.test(id || "")) return new Response("invalid subscription", { status: 400 });
    const secret = process.env.JUNO_BILLING_BRIDGE_SECRET || "";
    try {
      const url = new URL("/billing/stripe/reconcile", process.env.JUNO_BILLING_BACKEND_URL);
      if (url.protocol !== "https:" || secret.length < 32) throw new Error("not configured");
      const response = await fetch(url, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(18000),
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify({ subscriptionId: id }),
      });
      if (!response.ok || typeof (await response.json()).linked !== "boolean") throw new Error("not reconciled");
    } catch {
      // Do not mark the event processed before the durable commit; Stripe must retry.
      return new Response("reconciliation unavailable", { status: 503 });
    }
  }
  return new Response(JSON.stringify({ received: true }), { status: 200, headers: { "content-type": "application/json" } });
};
export const config = { path: "/api/stripe-webhook" };
