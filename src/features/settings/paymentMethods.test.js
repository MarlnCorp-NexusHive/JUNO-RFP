import { describe, it, expect } from "vitest";
import {
  DEFAULT_PAYMENT_METHOD,
  PAYMENT_METHOD_DEFS,
  isStubMethod,
  isStripeRoutedMethod,
  listPaymentMethodsForApp,
  normalizePaymentMethodId,
} from "./paymentMethods.js";

describe("paymentMethods", () => {
  it("keeps the six methods in the requested order", () => {
    expect(PAYMENT_METHOD_DEFS.map((m) => m.id)).toEqual([
      "paypal",
      "stripe",
      "apple_pay",
      "square",
      "stax",
      "visa",
    ]);
  });

  it("marks Stripe-routed methods as available in the app catalog", () => {
    const list = listPaymentMethodsForApp();
    expect(list.find((m) => m.id === "stripe").available).toBe(true);
    expect(list.find((m) => m.id === "apple_pay").status).toBe("via_stripe");
    expect(list.find((m) => m.id === "paypal").available).toBe(false);
    expect(isStripeRoutedMethod("visa")).toBe(true);
    expect(normalizePaymentMethodId("visa_preferred")).toBe("visa");
    expect(isStubMethod("stax")).toBe(true);
    expect(normalizePaymentMethodId("")).toBe(DEFAULT_PAYMENT_METHOD);
  });
});
