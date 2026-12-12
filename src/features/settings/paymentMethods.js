/**
 * In-app mirror of website/netlify/functions/payments/methods.mjs
 * Keep IDs, labels, and order identical.
 */

export const STRIPE_ROUTED_METHODS = new Set(["stripe", "apple_pay", "visa"]);
export const STUB_METHODS = new Set(["paypal", "square", "stax"]);
export const DEFAULT_PAYMENT_METHOD = "stripe";

export const PAYMENT_METHOD_DEFS = [
  {
    id: "paypal",
    label: "PayPal",
    shortBlurb: "Pay with your PayPal balance or linked cards.",
    routesTo: "stub",
  },
  {
    id: "stripe",
    label: "Stripe",
    shortBlurb: "Cards and wallets on Stripe’s PCI DSS Level 1 checkout.",
    routesTo: "stripe",
  },
  {
    id: "apple_pay",
    label: "Apple Pay",
    shortBlurb: "Apple Pay on Stripe Checkout when enabled in your Stripe Dashboard.",
    routesTo: "stripe",
  },
  {
    id: "square",
    label: "Square",
    shortBlurb: "Square Checkout when a merchant account is connected.",
    routesTo: "stub",
  },
  {
    id: "stax",
    label: "Stax",
    shortBlurb: "Stax Pay when a merchant account is connected.",
    routesTo: "stub",
  },
  {
    id: "visa",
    label: "Visa",
    shortBlurb: "Visa cards via Stripe Checkout.",
    routesTo: "stripe",
  },
];

/** Client-side catalog for Settings (demo highlights Stripe path as ready). */
export function listPaymentMethodsForApp() {
  return PAYMENT_METHOD_DEFS.map((def) => ({
    ...def,
    status: def.routesTo === "stripe" ? (def.id === "stripe" ? "live" : "via_stripe") : "stub",
    available: def.routesTo === "stripe",
  }));
}

export function normalizePaymentMethodId(raw) {
  let id = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
  if (id === "visa_preferred" || id === "visa_payment_preferred") id = "visa";
  if (PAYMENT_METHOD_DEFS.some((d) => d.id === id)) return id;
  return DEFAULT_PAYMENT_METHOD;
}

export function isStripeRoutedMethod(id) {
  return STRIPE_ROUTED_METHODS.has(normalizePaymentMethodId(id));
}

export function isStubMethod(id) {
  return STUB_METHODS.has(normalizePaymentMethodId(id));
}
