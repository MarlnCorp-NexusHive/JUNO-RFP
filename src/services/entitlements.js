import { getTrialSession } from "./trialAuthSession.js";
import { validateTabSession } from "./tabSessionManager.js";

// Capabilities are effective permissions supplied by the server, not a local SKU matrix.
export { FEATURE_CAPABILITIES } from "../../juno-backend/planPolicy.js";

export function isAccountSession(session = getTrialSession()) {
  if (session) return true;
  try {
    return !!localStorage.getItem("juno_trial_session") ||
      !!JSON.parse(localStorage.getItem("rbac_current_user") || "null")?.isTrialUser;
  } catch { return false; }
}

export function canAccess(capability, session = getTrialSession()) {
  if (!isAccountSession(session)) return validateTabSession().valid;
  return Boolean(session?.entitlements?.features?.includes(capability));
}

export function requireAccess(capability) {
  if (!canAccess(capability)) throw Object.assign(new Error("Your plan or role does not include this action."), { code: "feature_forbidden" });
}

export function canCreateWorkspace(count, session = getTrialSession()) {
  if (!isAccountSession(session)) return validateTabSession().valid;
  if (!canAccess("collaboration", session) || !Number.isInteger(count) || count < 0) return false;
  const max = session?.entitlements?.limits?.maxWorkspaces;
  return (count === 0 || canAccess("multipleWorkspaces", session)) &&
    (max === undefined || (Number.isSafeInteger(max) && count < max));
}

// Keep demo keys unchanged. Never reuse tenant-only legacy caches across identities or grants.
export function accountScope(session = getTrialSession()) {
  if (!session) return isAccountSession(null) ? "account-unverified" : "";
  const { tenantId, user, entitlements: e } = session;
  return JSON.stringify([tenantId, user?.id || user?.email, user?.role, e?.plan, e?.features, e?.limits]);
}
