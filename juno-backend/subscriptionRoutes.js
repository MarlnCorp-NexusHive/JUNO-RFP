import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { findTenantById } from "./trial/tenantStore.js";
import { canManageBilling, CUSTOM_FEATURES, LIMIT_KEYS, PLAN_FEATURES } from "./planPolicy.js";
import { boundCheckout } from "./boundCheckout.js";
import {
  getSubscription, getStripeTenant, saveCustomSubscription, saveStripeSubscription, stripeSnapshot, validSubId, validTenantId,
} from "./subscriptionLedger.js";

const fail = (status, message) => Object.assign(new Error(message), { status });
const match = (a, b) => typeof a === "string" && typeof b === "string" && b.length >= 32 &&
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
const tenantProof = id => createHmac("sha256", process.env.JUNO_BILLING_BRIDGE_SECRET).update(`checkout-tenant:v1:${id}`).digest("hex");
const jobs = new Map();
function serialize(id, work) {
  // Serialize the entire Stripe read + local commit, not just the write. Delayed or
  // duplicate notifications therefore cannot overwrite a newer read with an old one.
  const task = (jobs.get(id) || Promise.resolve()).catch(() => {}).then(work);
  jobs.set(id, task);
  return task.finally(() => { if (jobs.get(id) === task) jobs.delete(id); });
}
const guard = fn => async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try { await fn(req, res); }
  catch (err) {
    res.status(err.status || 503).json({ error: err.status ? err.message : "billing_temporarily_unavailable" });
  }
};
function authorize(req, name) {
  if (!match((req.get("authorization") || "").replace(/^Bearer /i, ""), process.env[name]) ||
      !/^Bearer /i.test(req.get("authorization") || "")) throw fail(403, "billing_access_denied");
}
function checkTenant(id) {
  const tenant = validTenantId(id) && findTenantById(id);
  if (!tenant) throw fail(404, "unknown_organization");
  if (tenant.walkthrough || tenant.permanent || tenant.neverExpires) throw fail(403, "demo_billing_disabled");
}
async function reconcile(id, manualTenant) {
  if (!validSubId(id)) throw fail(400, "invalid_subscription_id");
  return serialize(id, async () => {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key || !bridgeReady()) throw fail(503, "billing_not_configured");
    const response = await fetch(`https://api.stripe.com/v1/subscriptions/${id}?expand%5B%5D=latest_invoice`, {
      headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(12000), redirect: "error",
    });
    const sub = await response.json();
    // A missing object can indicate a misconfigured key/account; never silently
    // acknowledge it. Deleted subscriptions remain retrievable as "canceled".
    if (!response.ok || sub.id !== id || sub.object !== "subscription") throw fail(502, "stripe_lookup_failed");
    const original = getStripeTenant(id);
    const candidate = sub.metadata?.juno_tenant;
    const signedTenant = validTenantId(candidate) && match(sub.metadata?.juno_proof, tenantProof(candidate)) ? candidate : null;
    if (manualTenant && (original && original !== manualTenant || signedTenant && signedTenant !== manualTenant)) throw fail(409, "subscription_already_bound");
    const tenantId = original || signedTenant || manualTenant;
    if (!tenantId || !findTenantById(tenantId)) return { linked: false };
    checkTenant(tenantId);
    const snapshot = stripeSnapshot(sub);
    saveStripeSubscription(id, tenantId, snapshot);
    return { linked: true, status: snapshot.status, plan: snapshot.plan };
  });
}
const bridgeReady = () => (process.env.JUNO_BILLING_BRIDGE_SECRET || "").length >= 32;

function customGrant(body) {
  if (!["active", "inactive"].includes(body.status)) throw fail(400, "invalid_status");
  if (body.status === "inactive") return { status: "inactive", features: [], limits: {}, expiresAt: null };
  const { features = [], limits = {}, expiresAt = null } = body;
  if (!Array.isArray(features) || features.length > 200 || !features.every(k => CUSTOM_FEATURES.includes(k) || PLAN_FEATURES.custom.includes(k))) throw fail(400, "invalid_features");
  if (!limits || typeof limits !== "object" || Array.isArray(limits) || Object.keys(limits).length > 100 ||
      !Object.entries(limits).every(([k, v]) => LIMIT_KEYS.includes(k) && Number.isSafeInteger(v) && v >= 0)) throw fail(400, "invalid_limits");
  if (expiresAt !== null && (typeof expiresAt !== "string" || !Number.isFinite(Date.parse(expiresAt)))) throw fail(400, "invalid_expiry");
  return { status: "active", features: [...new Set(features)], limits, expiresAt: expiresAt && new Date(expiresAt).toISOString() };
}
export function registerSubscriptionRoutes(app) {
  // Existing auth middleware established these identities by resolving the bearer
  // session. No tenant id, email, role, or binding supplied by the UI is forwarded.
  app.post("/billing/checkout", guard(async (req, res) => {
    if (!/^Bearer \S+$/i.test(req.get("authorization") || "") || !req.trialUser || !req.trialTenant || !validTenantId(req.trialTenant.id)) throw fail(401, "workspace_auth_required");
    checkTenant(req.trialTenant.id);
    if (!canManageBilling(req.trialUser.role)) throw fail(403, "billing_manager_required");
    const id = req.trialTenant.id;
    if (getSubscription(id)) throw fail(409, "existing_subscription_contact_support");
    const site = process.env.JUNO_BILLING_SITE_URL;
    if (!bridgeReady() || !site || !process.env.STRIPE_SECRET_KEY || new URL(site).protocol !== "https:") throw fail(503, "billing_not_configured");
    const { plan: raw, period, paymentMethod = "stripe" } = req.body || {};
    const plan = raw === "pro" ? "professional" : raw === "ent" ? "enterprise_pro" : raw;
    if (!["team", "professional", "enterprise_pro"].includes(plan) || !["monthly", "annual"].includes(period) ||
        !["stripe", "apple_pay", "visa"].includes(paymentMethod)) throw fail(400, "invalid_selection");
    res.json(await serialize(`checkout:${id}`, () => boundCheckout(id, { plan, period, paymentMethod }, site, tenantProof(id))));
  }));
  app.post("/billing/stripe/reconcile", guard(async (req, res) => {
    authorize(req, "JUNO_BILLING_BRIDGE_SECRET");
    res.json(await reconcile(req.body?.subscriptionId));
  }));
  app.put("/billing/admin/stripe-binding", guard(async (req, res) => {
    authorize(req, "JUNO_CUSTOM_PROVISIONING_TOKEN");
    checkTenant(req.body?.tenantId);
    res.json(await reconcile(req.body.subscriptionId, req.body.tenantId));
  }));
  app.put("/billing/admin/custom", guard(async (req, res) => {
    authorize(req, "JUNO_CUSTOM_PROVISIONING_TOKEN");
    checkTenant(req.body?.tenantId);
    const grant = customGrant(req.body);
    saveCustomSubscription(req.body.tenantId, grant);
    res.json({ plan: "custom", ...grant });
  }));
}
