// Only run via entitlement-browser.mjs: cwd is a fresh, source-only backend copy.
import assert from "node:assert/strict";
import net from "node:net";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import checkoutHandler from "../../website/netlify/functions/checkout.mjs";

const cwd = process.cwd();
assert.equal(path.dirname(path.dirname(cwd)), os.tmpdir());
assert.ok(path.basename(path.dirname(cwd)).startsWith("juno-browser-"));
assert.equal(process.env.TRIAL_DATA_PATH, path.join(cwd, "data", "trial.json"));
const localModelOrigin = new URL(process.env.OPENAI_BASE_URL).origin;
assert.equal(new URL(localModelOrigin).hostname, "127.0.0.1");
const fetchLocal = globalThis.fetch;
Object.assign(process.env, {
  URL: "https://fixture-site.invalid", JUNO_BILLING_SITE_URL: "https://fixture-site.invalid",
  JUNO_BILLING_BRIDGE_SECRET: "browser-fixture-only-".repeat(3), STRIPE_SECRET_KEY: "fixture",
  STRIPE_PRICE_PRO_ANNUAL: "price_FixtureAnnualPro",
});
let trialTenantId, firstPayment = true;
globalThis.fetch = (input, ...args) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.href === "https://fixture-site.invalid/api/checkout")
    return checkoutHandler(new Request(url, args[0]));
  if (url.href === "https://api.stripe.com/v1/checkout/sessions") {
    const form = args[0].body;
    assert.equal(form.get("subscription_data[metadata][juno_tenant]"), trialTenantId);
    assert.equal(form.get("line_items[0][price]"), "price_FixtureAnnualPro");
    if (firstPayment) {
      firstPayment = false;
      return Promise.resolve(Response.json({ error: { code: "fixture_failure" } }, { status: 503 }));
    }
    return Promise.resolve(Response.json({ id: "cs_test_fixture", url: "https://checkout.stripe.com/c/pay/fixture" }));
  }
  if (url.origin !== localModelOrigin) throw new Error("Non-fixture HTTP request blocked in browser tests.");
  return fetchLocal(input, ...args);
};
const load = name => import(pathToFileURL(path.join(cwd, name)).href);
const { createTrialTenant, loadTrialDb, saveTrialDb } = await load("trial/tenantStore.js");
const { saveCustomSubscription, saveStripeSubscription } = await load("subscriptionLedger.js");
const { putTenantFeature } = await load("trial/featureStore.js");
const password = process.env.WALKTHROUGH_PASSWORD;
for (const name of ["team", "professional", "enterprise_pro", "crm", "erp", "trial"]) {
  const companyName = `Browser fixture ${name}`;
  const account = login => createTrialTenant({ companyName, contactName: login, password, email: `${login}@example.test` });
  const { tenant } = account(name);
  if (name === "trial") {
    trialTenantId = tenant.id;
    const { user } = account("trial-writer");
    const db = loadTrialDb();
    db.users.find(u => u.id === user.id).role = "Writer";
    saveTrialDb(db);
  }
  if (name === "professional") {
    const { user } = account("reviewer");
    const db = loadTrialDb();
    db.users.find(u => u.id === user.id).role = "Reviewer";
    saveTrialDb(db);
    putTenantFeature(tenant.id, "colorReviews", { pursuits: [{
      id: "browser-review", name: "Fixture signoff", criteria: [], sections: [],
      gates: [{ k: "red", status: "done", items: [] }], team: { approver: "professional@example.test" },
    }] });
  }
  if (["crm", "erp"].includes(name)) saveCustomSubscription(tenant.id, {
    status: "active", features: [`${name}Integration`], limits: { aiMonthlyLimit: name === "crm" ? 9 : 17 },
  });
  else if (name !== "trial") saveStripeSubscription(`sub_${name.replace("_", "")}`, tenant.id, {
    plan: name, status: "active", source: "stripe", expiresAt: "2099-01-01T00:00:00Z", features: [], limits: {},
  });
}
// Run the actual Express entrypoint, but bind only an OS-assigned loopback port.
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (_port, cb) {
  net.Server.prototype.listen = listen;
  return listen.call(this, 0, "127.0.0.1", () => {
    cb?.();
    process.send({ port: this.address().port });
  });
};
await load("index.js");
