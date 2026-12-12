import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { sanitizeRichHtml } from "../../src/utils/sanitizeHtml.js";
import { normalizeBriefKey } from "../grantBriefService.js";
import stripeWebhook from "../../website/netlify/functions/stripe-webhook.mjs";
import checkoutFn from "../../website/netlify/functions/checkout.mjs";
import paymentMethodsFn from "../../website/netlify/functions/payment-methods.mjs";
import {
  DEFAULT_PAYMENT_METHOD,
  isStubMethod,
  isStripeRoutedMethod,
  normalizePaymentMethodId,
  resolvePaymentMethods,
} from "../../website/netlify/functions/payments/methods.mjs";

test("client sanitizeRichHtml strips XSS vectors while keeping safe formatting", () => {
  const dirty =
    '<h2 onclick="evil()">Scope</h2><p onmouseover=alert(1) style="background:url(javascript:alert(2))">Hello <strong>World</strong> <em>Team</em></p><script>fetch("https://evil.com")</script><iframe src="https://evil.com"></iframe><svg onload=alert(3)></svg>';
  const clean = sanitizeRichHtml(dirty);
  assert.equal(clean.includes("script"), false);
  assert.equal(clean.includes("iframe"), false);
  assert.equal(clean.includes("svg"), false);
  assert.equal(clean.includes("onmouseover"), false);
  assert.equal(clean.includes("onclick"), false);
  assert.equal(clean.includes("javascript:"), false);
  assert.equal(clean.includes("style="), false);
  assert.equal(clean.includes("<h2>Scope</h2>"), true);
  assert.equal(clean.includes("<p>Hello <strong>World</strong> <em>Team</em></p>"), true);
});

test("grantBriefService normalizeBriefKey sanitizes path traversal attempts", () => {
  const k = normalizeBriefKey("../../etc", "../passwd?foo=1");
  assert.equal(k.includes("/"), false);
  assert.equal(k.includes("\\"), false);
  assert.throws(() => normalizeBriefKey("grants", ""), /opportunityId is required/i);
});

test("stripe-webhook rejects invalid signatures, non-POST, and malformed JSON", async () => {
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret_123";

  const rMethod = await stripeWebhook(new Request("https://junorfp.com/api/stripe-webhook", { method: "GET" }));
  assert.equal(rMethod.status, 405);

  const rBadSig = await stripeWebhook(
    new Request("https://junorfp.com/api/stripe-webhook", {
      method: "POST",
      headers: { "stripe-signature": "t=123,v1=deadbeef" },
      body: "{}",
    }),
  );
  assert.equal(rBadSig.status, 400);

  // Valid signature but malformed JSON -> must return 400, not 500
  const ts = Math.floor(Date.now() / 1000);
  const badJson = "{not valid json";
  const sigBadJson = crypto
    .createHmac("sha256", process.env.STRIPE_WEBHOOK_SECRET)
    .update(`${ts}.${badJson}`, "utf8")
    .digest("hex");
  const rMalformed = await stripeWebhook(
    new Request("https://junorfp.com/api/stripe-webhook", {
      method: "POST",
      headers: { "stripe-signature": `t=${ts}, v1=${sigBadJson}` },
      body: badJson,
    }),
  );
  assert.equal(rMalformed.status, 400);

  // A valid unrelated event needs no subscription reconciliation.
  const goodBody = JSON.stringify({
    id: "evt_test_1",
    type: "customer.updated",
    data: { object: { id: "cus_1" } },
  });
  const sigGood = crypto
    .createHmac("sha256", process.env.STRIPE_WEBHOOK_SECRET)
    .update(`${ts}.${goodBody}`, "utf8")
    .digest("hex");
  const rGood = await stripeWebhook(
    new Request("https://junorfp.com/api/stripe-webhook", {
      method: "POST",
      headers: { "stripe-signature": `t=${ts}, v1=${sigGood}` },
      body: goodBody,
    }),
  );
  assert.equal(rGood.status, 200);
});

test("payment methods catalog resolves live, via_stripe, and stub statuses", () => {
  const withStripe = resolvePaymentMethods({ STRIPE_SECRET_KEY: "sk_test_x" });
  assert.equal(withStripe.length, 6);
  assert.equal(withStripe[0].id, "paypal");
  assert.equal(withStripe[1].id, "stripe");
  assert.equal(withStripe[1].status, "live");
  assert.equal(withStripe[2].id, "apple_pay");
  assert.equal(withStripe[2].status, "via_stripe");
  assert.equal(withStripe[5].id, "visa");
  assert.equal(withStripe[5].label, "Visa");
  assert.equal(withStripe.find((m) => m.id === "square").status, "stub");
  const stubsWithKeys = resolvePaymentMethods({ PAYPAL_CLIENT_ID: "configured", SQUARE_ACCESS_TOKEN: "configured", STAX_API_KEY: "configured" }).filter(m => isStubMethod(m.id));
  assert.ok(stubsWithKeys.every(m => !m.available && m.status === "stub"));
  assert.equal(normalizePaymentMethodId("Apple Pay"), "apple_pay");
  assert.equal(normalizePaymentMethodId("visa_preferred"), "visa");
  assert.equal(normalizePaymentMethodId("nope"), DEFAULT_PAYMENT_METHOD);
  assert.equal(isStripeRoutedMethod("visa"), true);
  assert.equal(isStubMethod("paypal"), true);
});

test("payment-methods API returns catalog without secrets", async () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  const rGet = await paymentMethodsFn(
    new Request("https://junorfp.com/api/payment-methods", { method: "GET" }),
  );
  assert.equal(rGet.status, 200);
  const body = await rGet.json();
  assert.equal(Array.isArray(body.methods), true);
  assert.equal(body.methods.length, 6);
  assert.equal(body.stripeConfigured, true);
  assert.equal(JSON.stringify(body).includes("sk_test"), false);

  const rPost = await paymentMethodsFn(
    new Request("https://junorfp.com/api/payment-methods", { method: "POST" }),
  );
  assert.equal(rPost.status, 405);
});

test("checkout function enforces method, origin allowlist, valid plan, and paymentMethod", async () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  process.env.URL = "https://junorfp.com";

  const rGet = await checkoutFn(new Request("https://junorfp.com/api/checkout", { method: "GET" }));
  assert.equal(rGet.status, 405);

  const rOrigin = await checkoutFn(
    new Request("https://junorfp.com/api/checkout", {
      method: "POST",
      headers: { origin: "https://evil.example.com", "content-type": "application/json" },
      body: JSON.stringify({ plan: "team", period: "monthly" }),
    }),
  );
  assert.equal(rOrigin.status, 403);

  const rPlan = await checkoutFn(
    new Request("https://junorfp.com/api/checkout", {
      method: "POST",
      headers: { origin: "https://junorfp.com", "content-type": "application/json" },
      body: JSON.stringify({ plan: "nonexistent", period: "monthly" }),
    }),
  );
  assert.equal(rPlan.status, 400);

  const rStub = await checkoutFn(
    new Request("https://junorfp.com/api/checkout", {
      method: "POST",
      headers: { origin: "https://junorfp.com", "content-type": "application/json" },
      body: JSON.stringify({ plan: "team", period: "monthly", paymentMethod: "paypal" }),
    }),
  );
  assert.equal(rStub.status, 503);
  const stubBody = await rStub.json();
  assert.equal(stubBody.error, "provider_unavailable");
  assert.equal(stubBody.provider, "paypal");

  const rSquare = await checkoutFn(
    new Request("https://junorfp.com/api/checkout", {
      method: "POST",
      headers: { origin: "https://junorfp.com", "content-type": "application/json" },
      body: JSON.stringify({ plan: "team", period: "monthly", paymentMethod: "square" }),
    }),
  );
  assert.equal(rSquare.status, 503);
});
