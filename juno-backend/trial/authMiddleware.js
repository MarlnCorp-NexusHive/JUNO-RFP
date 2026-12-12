import {
  assertAiQuota,
  getUsageSnapshot,
  publicTenant,
  publicUser,
  recordAiUsage,
  resolveSession,
} from "./tenantStore.js";
import { getSubscription } from "../subscriptionLedger.js";
import { hasCapability, resolveEntitlements } from "../planPolicy.js";
import { aiOperation } from "./aiOperation.js";

export function userEntitlements(user, tenant) {
  return resolveEntitlements(getSubscription(tenant.id), user, tenant);
}

export const denyCapability = (res, capability) => res.status(403).json({
  error: "This feature is not available for your plan or role.", code: "feature_forbidden", capability,
});

export function requireCapability(capability) {
  return (req, res, next) => requireTrialAuth(req, res, () =>
    hasCapability(req.entitlements, capability) ? next() : denyCapability(res, capability));
}

function extractBearer(req) {
  const header = req.headers.authorization || req.headers.Authorization || "";
  const m = String(header).match(/^Bearer\s+(.+)$/i);
  if (m) return m[1].trim();
  if (req.query?.trialToken) return String(req.query.trialToken).trim();
  return "";
}

/** Attach trial context when a valid trial token is present. Never blocks demo (no token). */
export function attachTrialContext(req, res, next) {
  const token = extractBearer(req);
  if (!token) return next();
  res.setHeader("Cache-Control", "private, no-store");
  const resolved = resolveSession(token);
  if (!resolved) {
    req.trialAuthError = { code: "invalid_session", message: "Invalid session" };
    return next();
  }
  if (resolved.invalid) {
    req.trialAuthError = resolved;
    return next();
  }
  req.trialToken = token;
  req.entitlements = userEntitlements(resolved.user, resolved.tenant);
  req.trialUser = { ...publicUser(resolved.user), entitlements: req.entitlements };
  req.trialTenant = publicTenant(resolved.tenant);
  req.tenantId = resolved.tenant.id;
  req.trialTenantFull = resolved.tenant;
  next();
}

/**
 * For metered AI routes:
 * - No customer tenant or a public walkthrough → no billed requests
 * - Invalid/expired trial token → 401
 * - Valid customer → reserve one request at its first provider dispatch, not at HTTP completion
 */
export function meterTrialAi(req, res, next) {
  if (req.trialAuthError) {
    return res.status(401).json({
      error: req.trialAuthError.message || "Trial session invalid",
      code: req.trialAuthError.code || "trial_auth_error",
    });
  }
  if (!req.trialTenantFull || req.trialTenantFull.permanent || req.trialTenantFull.neverExpires ||
      req.trialTenantFull.walkthrough)
    return res.status(403).json({ code: "demo_ai_disabled", error: "Live AI is not available in the public sample." });

  if (!hasCapability(req.entitlements, "sageAi")) return denyCapability(res, "sageAi");
  const tenantId = req.trialTenantFull.id;
  const quota = assertAiQuota(req.trialTenantFull);
  if (!quota.ok) {
    return res.status(429).json({
      error: quota.message,
      code: quota.code,
      usage: quota.usage,
    });
  }

  let recorded = false;
  return aiOperation.run({
    tenantId, user: req.trialUser, path: req.originalUrl || req.url,
    reserve() {
      if (recorded) return;
      const current = assertAiQuota(req.trialTenantFull);
      if (!current.ok) throw Object.assign(new Error(current.message), { code: current.code, statusCode: 429 });
      recordAiUsage(tenantId, 1);
      recorded = true;
    },
  }, next);
}

export function requireTrialAuth(req, res, next) {
  if (req.trialAuthError) {
    return res.status(401).json({
      error: req.trialAuthError.message || "Trial session invalid",
      code: req.trialAuthError.code || "trial_auth_error",
    });
  }
  if (!req.trialUser || !req.trialTenant) {
    return res.status(401).json({ error: "Trial authentication required", code: "trial_auth_required" });
  }
  next();
}

export function trialUsageForRequest(req) {
  if (!req.trialTenantFull) return null;
  return getUsageSnapshot(req.trialTenantFull);
}
