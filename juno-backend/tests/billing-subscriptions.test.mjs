import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import checkout from "../../website/netlify/functions/checkout.mjs";
import webhook from "../../website/netlify/functions/stripe-webhook.mjs";
import { registerSubscriptionRoutes } from "../subscriptionRoutes.js";
import { getSubscription, stripeSnapshot } from "../subscriptionLedger.js";
import { attachTrialContext } from "../trial/authMiddleware.js";
import { createTrialTenant, createSession, revokeSession, flushTrialDbSync, loadTrialDb, saveTrialDb } from "../trial/tenantStore.js";

test("org checkout, canonical reconciliation, revocation, unbound sales and Custom provisioning", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "juno-billing-"));
  const env = {
    TRIAL_DATA_PATH: path.join(dir, "trial.json"), JUNO_SUBSCRIPTION_LEDGER_PATH: path.join(dir, "ledger.json"),
    JUNO_BILLING_BRIDGE_SECRET: "b".repeat(40), JUNO_CUSTOM_PROVISIONING_TOKEN: "a".repeat(40),
    JUNO_BILLING_SITE_URL: "https://site.test", URL: "https://site.test", JUNO_BILLING_BACKEND_URL: "https://api.test",
    STRIPE_SECRET_KEY: "test", STRIPE_WEBHOOK_SECRET: "sig", STRIPE_PRICE_TEAM_MONTHLY: "price_T",
    STRIPE_PRICE_PRO_MONTHLY: "price_P", STRIPE_PRICE_ENT_MONTHLY: "price_E",
    STRIPE_PRICE_TEAM_ANNUAL: "price_AT",
  };
  const original = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    flushTrialDbSync();
    for (const [k,v] of Object.entries(original)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    // Let asynchronous atomic writes release their temp files before removing fixtures.
    process.once("exit", () => fs.rmSync(dir, { recursive: true, force: true }));
  });
  const tenant = createTrialTenant({ companyName: "Buyer", email: "one@buyer.test", password: "pass123456" });
  const other = createTrialTenant({ companyName: "Seller", email: "two@buyer.test", password: "pass123456" });
  const { token } = createSession(tenant.user, tenant.tenant);
  const app = express(); app.use(express.json(), attachTrialContext); registerSubscriptionRoutes(app);
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const call = globalThis.fetch;
  const base = `http://127.0.0.1:${server.address().port}`;
  const route = (url, body, bearer, method = "POST") => call(base + url, {
    method, headers: { "content-type": "application/json", authorization: `Bearer ${bearer || "none"}` }, body: JSON.stringify(body),
  });
  let form, upstreamOK = true, creations = 0, checkoutStatus = "open", expirations = 0;
  let loseFirstResponse = true;
  const stripeIdempotency = new Map();
  const hosted = "https://checkout.stripe.com/c/pay/test";
  const sub = {
    id: "sub_A", object: "subscription", status: "active", current_period_end: Math.floor(Date.now()/1000) + 3600,
    items: { data: [{ price: { id: "price_P" } }] }, latest_invoice: { status: "paid" }, metadata: {},
  };
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    switch (String(url)) {
      case "https://site.test/api/checkout": {
        const result = await checkout(new Request(url, opts));
        if (loseFirstResponse) { loseFirstResponse = false; throw Error("Response lost after creation"); }
        return result;
      }
      case "https://api.stripe.com/v1/checkout/sessions": {
        const key = opts.headers["idempotency-key"];
        if (stripeIdempotency.has(key)) return Response.json(stripeIdempotency.get(key));
        form = opts.body; checkoutStatus = "open"; creations++;
        const created = { url: hosted, id: `cs_test_${creations}` };
        stripeIdempotency.set(key, created);
        return Response.json(created);
      }
      case `https://api.stripe.com/v1/checkout/sessions/cs_test_${creations}`:
        return Response.json({ id: `cs_test_${creations}`, status: checkoutStatus, url: hosted });
      case `https://api.stripe.com/v1/checkout/sessions/cs_test_${creations}/expire`:
        expirations++; return Response.json({ status: "expired" });
      case "https://api.test/billing/stripe/reconcile": return call(`${base}/billing/stripe/reconcile`, opts);
      case `https://api.stripe.com/v1/subscriptions/${sub.id}?expand%5B%5D=latest_invoice`:
        return upstreamOK ? Response.json(sub) : Response.json({}, { status: 500 });
      default: throw new Error("Unexpected upstream URL");
    }
  });
  async function notify(type = "customer.subscription.updated") {
    const text = JSON.stringify({ type, id: "evt_repeat", data: { object: {
      id: sub.id, status: "active", metadata: { plan: "enterprise_pro" },
    } } });
    const ts = Math.floor(Date.now()/1000);
    const sig = createHmac("sha256", env.STRIPE_WEBHOOK_SECRET).update(`${ts}.${text}`).digest("hex");
    return webhook(new Request("https://site.test/api/stripe-webhook", { method: "POST",
      headers: { "stripe-signature": `t=${ts},v1=${sig}` }, body: text }));
  }
  const id = tenant.tenant.id, otherId = other.tenant.id;
  const purchase = { plan: "pro", period: "monthly", tenantId: otherId, customer: { org: "Seller", email: "two@buyer.test" } };
  assert.equal((await route("/billing/checkout", purchase)).status, 401);
  const db = loadTrialDb();
  const second = db.users.find(u => u.id === other.user.id);
  second.role = "Reviewer"; saveTrialDb(db);
  const reviewerToken = createSession(other.user, other.tenant).token;
  assert.equal((await route("/billing/checkout", { ...purchase, role: "owner" }, reviewerToken)).status, 403);
  assert.equal((await route("/billing/checkout", { plan: "custom", period: "monthly" }, token)).status, 400);
  assert.equal((await route("/billing/checkout", purchase, token)).status, 503);
  assert.deepEqual(await Promise.all([1, 2].map(async () => (await route("/billing/checkout", purchase, token)).status)), [200, 200]);
  assert.equal(creations, 1);
  assert.equal(form.get("line_items[0][price]"), "price_P");
  assert.equal(form.get("subscription_data[metadata][juno_tenant]"), id);
  const switched = await route("/billing/checkout", { plan: "team", period: "annual" }, token);
  assert.equal(switched.status, 200);
  assert.equal(expirations, 1); assert.equal(creations, 2);
  assert.equal(form.get("line_items[0][price]"), "price_AT");
  checkoutStatus = "complete";
  assert.equal((await route("/billing/checkout", purchase, token)).status, 409);
  assert.equal(creations, 2);
  sub.metadata = { plan: "enterprise_pro", juno_tenant: id, juno_proof: form.get("subscription_data[metadata][juno_proof]") };
  assert.equal(getSubscription(id), null); // checkout is not proof of purchase
  revokeSession(token);
  upstreamOK = false;
  assert.equal((await notify()).status, 503);
  upstreamOK = true;
  assert.equal((await notify()).status, 200);
  assert.equal(getSubscription(id).plan, "professional");
  const managerToken = createSession(tenant.user, tenant.tenant).token;
  assert.equal((await route("/billing/checkout", purchase, managerToken)).status, 409);
  assert.equal(creations, 2);
  assert.equal(getSubscription(otherId), null);
  const file = fs.readFileSync(env.JUNO_SUBSCRIPTION_LEDGER_PATH, "utf8");
  assert.equal((await notify()).status, 200);
  assert.equal(fs.readFileSync(env.JUNO_SUBSCRIPTION_LEDGER_PATH, "utf8"), file);
  sub.items.data[0].price.id = "price_E";
  await notify(); assert.equal(getSubscription(id).plan, "enterprise_pro");
  sub.items.data[0].price.id = "price_Unknown";
  await notify(); assert.equal(getSubscription(id).status, "inactive");
  sub.items.data[0].price.id = "price_T";
  sub.latest_invoice.status = "open"; await notify(); assert.equal(getSubscription(id).status, "inactive");
  sub.latest_invoice.status = "paid"; sub.status = "canceled";
  await notify("customer.subscription.deleted"); await notify();
  assert.equal(getSubscription(id).status, "inactive"); // delayed "active" notification cannot revive it
  const admin = env.JUNO_CUSTOM_PROVISIONING_TOKEN;
  const bind = (tenantId, bearer) => route("/billing/admin/stripe-binding", { tenantId, subscriptionId: sub.id }, bearer, "PUT");
  assert.equal((await bind(otherId, admin)).status, 409);

  sub.id = "sub_B"; sub.status = "active"; sub.metadata = { juno_tenant: otherId, juno_proof: "wrong" };
  await notify(); assert.equal(getSubscription(otherId), null);
  assert.equal((await bind(otherId, env.JUNO_BILLING_BRIDGE_SECRET)).status, 403);
  assert.equal((await bind(otherId, admin)).status, 200);
  assert.equal(getSubscription(otherId).plan, "team");

  const custom = (body, bearer = admin) => route("/billing/admin/custom", { tenantId: id, ...body }, bearer, "PUT");
  const grant = { status: "active", features: ["customReports"], limits: { maxWorkspaces: 7 } };
  assert.equal((await custom(grant, token)).status, 403);
  assert.equal((await custom({ ...grant, tenantId: "unknown" })).status, 404);
  assert.equal((await custom({ ...grant, features: ["bogus"] })).status, 400);
  assert.equal((await custom({ ...grant, limits: { maxWorkspaces: -1 } })).status, 400);
  assert.equal((await custom(grant)).status, 200);
  assert.deepEqual(getSubscription(id).features, ["customReports"]);
  assert.equal(getSubscription(id).limits.maxWorkspaces, 7);
  assert.equal(getSubscription(id).plan, "custom");
  assert.equal((await custom({ ...grant, expiresAt: "2001-01-01T00:00:00Z" })).status, 200);
  assert.equal(getSubscription(id).status, "inactive");
  await custom(grant); await custom({ status: "inactive" });
  assert.equal(getSubscription(id).status, "inactive");
  assert.equal(getSubscription(otherId).status, "active");
  const pub = new Request("https://site.test/api/checkout", { method: "POST", body: JSON.stringify(purchase) });
  assert.equal((await checkout(pub.clone())).status, 200);
  assert.equal(form.has("subscription_data[metadata][juno_tenant]"), false);
  assert.equal((await checkout(new Request(pub, { headers: { "x-juno-tenant": otherId, "x-juno-proof": "fake" } }))).status, 403);
  assert.equal((await route("/billing/stripe/reconcile", { subscriptionId: sub.id }, admin)).status, 403);
  assert.equal(stripeSnapshot(sub, { STRIPE_PRICE_TEAM_MONTHLY: "price_T", STRIPE_PRICE_PRO_MONTHLY: "price_T" }).status, "inactive");
  assert.equal(stripeSnapshot({ ...sub, pause_collection: { behavior: "void" } }).status, "inactive");
  assert.equal(stripeSnapshot({ ...sub, current_period_end: 1 }).status, "inactive");
  assert.equal(stripeSnapshot({ ...sub, items: { has_more: true, data: sub.items.data } }).status, "inactive");
  assert.equal(stripeSnapshot({ ...sub, cancel_at_period_end: true }).status, "active");
});
