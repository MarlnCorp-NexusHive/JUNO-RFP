/**
 * Trial auth session (logical multi-tenancy).
 * Demo mode: no session → Proposal Manager localStorage keys stay global (unchanged).
 * Trial mode: session present → keys scoped by tenantId; API calls send Bearer token.
 */

import { PROJECT_TEAM_NAME } from "../utils/projectTeam.js";
import { PLAN_FEATURES } from "../../juno-backend/planPolicy.js";

const SESSION_KEY = "juno_trial_session";
export const SESSION_CHANGED = "juno:trial-session-changed";

function notifySessionChange() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_CHANGED));
}

export function normalizeEntitlements(value) {
  if (!value || typeof value.plan !== "string" || (!Object.hasOwn(PLAN_FEATURES, value.plan) && !["trial", "walkthrough"].includes(value.plan))
    || (value.status !== undefined && value.status !== "active") || !Array.isArray(value.features)
    || !value.features.every(f => typeof f === "string")) return null;
  const limits = value.limits ?? {};
  if (typeof limits !== "object" || Array.isArray(limits) ||
      Object.values(limits).some(n => !Number.isSafeInteger(n) || n < 0)) return null;
  return {
    plan: value.plan,
    features: [...new Set(value.features.filter(f => typeof f === "string"))].sort(),
    limits: Object.fromEntries(Object.keys(limits).sort().map(k => [k, limits[k]])),
  };
}

export function getTrialSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !parsed?.tenantId) return null;
    if (parsed.expiresAt && Date.parse(parsed.expiresAt) <= Date.now()) {
      return null;
    }
    return { ...parsed, entitlements: normalizeEntitlements(parsed.entitlements) };
  } catch {
    return null;
  }
}

export function setTrialSession(payload) {
  const session = {
    token: payload.token,
    expiresAt: payload.expiresAt,
    tenantId: payload.tenant?.id || payload.tenantId,
    tenantName: payload.tenant?.name || payload.tenantName || "",
    trialEndsAt: payload.tenant?.trialEndsAt || payload.trialEndsAt || "",
    brandLogo: payload.tenant?.brandLogo || payload.brandLogo || "marln",
    user: payload.user || null,
    entitlements: normalizeEntitlements(payload.entitlements),
    usage: payload.usage || null,
    savedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    notifySessionChange();
  } catch {
    /* ignore storage quota / private mode errors */
  }
  return session;
}

/** Keep the signed-in profile in sync after a rectification update. */
export function patchTrialSessionUser(patch) {
  const current = getTrialSession();
  if (!current || !patch || typeof patch !== "object") return current;
  const nextUser = { ...(current.user || {}), ...patch };
  const session = {
    ...current,
    user: nextUser,
    savedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* ignore storage quota / private mode errors */
  }
  if (patch.name) {
    try {
      const raw = localStorage.getItem("rbac_current_user");
      if (raw) {
        const rbac = JSON.parse(raw);
        rbac.name = patch.name;
        rbac.displayName = patch.name;
        localStorage.setItem("rbac_current_user", JSON.stringify(rbac));
      }
    } catch {
      /* ignore malformed local profile */
    }
  }
  return session;
}

export function clearTrialSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
    notifySessionChange();
  } catch {
    /* ignore */
  }
}

/** Apply /me only to the same login. Never let a late response restore another user's grants. */
export function applyVerifiedProfile(token, data) {
  const current = getTrialSession();
  if (!token || current?.token !== token) return null;
  if (!data?.user?.id || data.user.id !== current.user?.id || data.tenant?.id !== current.tenantId)
    throw new Error("Account identity changed. Sign in again.");
  localStorage.setItem("rbac_current_user", JSON.stringify(trialUserToRbacUser(data)));
  const next = setTrialSession({ ...current, ...data, token });
  if (localStorage.getItem(SESSION_KEY) !== JSON.stringify(next)) throw new Error("Could not save verified account permissions.");
  return next;
}

export function isTrialMode() {
  return !!getTrialSession()?.tenantId;
}

export function getTrialTenantId() {
  return getTrialSession()?.tenantId || null;
}

export function trialUserToRbacUser(loginPayload) {
  const user = loginPayload.user;
  const tenant = loginPayload.tenant;
  return {
    id: user.id,
    username: user.email,
    name: user.name,
    email: user.email,
    collabEmail: user.email,
    team: user.team || PROJECT_TEAM_NAME,
    role: user.role || "",
    tenantId: tenant.id,
    tenantName: tenant.name,
    trialEndsAt: tenant.trialEndsAt,
    brandLogo: tenant.brandLogo || "marln",
    isTrialUser: true,
    entitlements: normalizeEntitlements(loginPayload.entitlements),
  };
}
