// GET /api/payment-methods — catalog with live/stub flags from env (no secrets returned).
import { resolvePaymentMethods } from "./payments/methods.mjs";

const json = (b, s = 200) =>
  new Response(JSON.stringify(b), {
    status: s,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export default async (req) => {
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  const methods = resolvePaymentMethods(process.env);
  return json({
    methods,
    defaultMethod: "stripe",
    stripeConfigured: methods.some((m) => m.id === "stripe" && m.status === "live"),
  });
};

export const config = { path: "/api/payment-methods" };
