/**
 * Shared payment-method catalog for JunoRFP checkout.
 * Stripe (cards / Apple Pay / Visa) is the implemented path. A merchant key alone is not an adapter.
 */

export const STRIPE_ROUTED_METHODS = new Set(["stripe", "apple_pay", "visa"]);
export const STUB_METHODS = new Set(["paypal", "square", "stax"]);

/** Fixed order matching product request. */
export const PAYMENT_METHOD_DEFS = [
  {
    id: "paypal",
    label: "PayPal",
    shortBlurb: "Pay with your PayPal balance or linked cards.",
    routesTo: "stub",
    envFlag: "PAYPAL_CLIENT_ID",
  },
  {
    id: "stripe",
    label: "Stripe",
    shortBlurb: "Cards and wallets on Stripe’s PCI DSS Level 1 checkout.",
    routesTo: "stripe",
    envFlag: "STRIPE_SECRET_KEY",
  },
  {
    id: "apple_pay",
    label: "Apple Pay",
    shortBlurb: "Apple Pay on Stripe Checkout when enabled in your Stripe Dashboard.",
    routesTo: "stripe",
    envFlag: null,
  },
  {
    id: "square",
    label: "Square",
    shortBlurb: "Square Checkout when a merchant account is connected.",
    routesTo: "stub",
    envFlag: "SQUARE_ACCESS_TOKEN",
  },
  {
    id: "stax",
    label: "Stax",
    shortBlurb: "Stax Pay when a merchant account is connected.",
    routesTo: "stub",
    envFlag: "STAX_API_KEY",
  },
  {
    id: "visa",
    label: "Visa",
    shortBlurb: "Visa cards via Stripe Checkout.",
    routesTo: "stripe",
    envFlag: null,
  },
];

function envPresent(env, key) {
  if (!key) return false;
  const v = env?.[key];
  return typeof v === "string" && v.trim().length > 0;
}

/**
 * Resolve catalog statuses from environment.
 * @param {NodeJS.ProcessEnv|Record<string,string|undefined>} [env]
 */
export function resolvePaymentMethods(env = process.env) {
  const stripeLive = envPresent(env, "STRIPE_SECRET_KEY");
  return PAYMENT_METHOD_DEFS.map((def) => {
    let status = "stub";
    if (def.routesTo === "stripe") {
      if (def.id === "stripe") status = stripeLive ? "live" : "not_configured";
      else status = stripeLive ? "via_stripe" : "not_configured";
    }
    return {
      id: def.id,
      label: def.label,
      shortBlurb: def.shortBlurb,
      routesTo: def.routesTo,
      status,
      available: status === "live" || status === "via_stripe",
    };
  });
}

export function normalizePaymentMethodId(raw) {
  let id = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
  if (id === "visa_preferred" || id === "visa_payment_preferred") id = "visa";
  if (PAYMENT_METHOD_DEFS.some((d) => d.id === id)) return id;
  return "stripe";
}

export function isStripeRoutedMethod(id) {
  return STRIPE_ROUTED_METHODS.has(normalizePaymentMethodId(id));
}

export function isStubMethod(id) {
  return STUB_METHODS.has(normalizePaymentMethodId(id));
}

/** Default selection when none stored. */
export const DEFAULT_PAYMENT_METHOD = "stripe";
