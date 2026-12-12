import { rfpCollab } from "../../services/rfpCollabApi.js";
import { getTrialSession } from "../../services/trialAuthSession.js";
import { scopedStorageKey } from "../../services/tenantScopedStorage.js";
import { canAccess } from "../../services/entitlements.js";
import { normalizeRole } from "../../../juno-backend/planPolicy.js";
import { isProjectTeamName } from "../../utils/projectTeam.js";

const KEY = "juno_rfp_collab_session";

const PM_ROLE = "Proposal Manager";

const RFP_COLLAB_TEAM = "RFP Collaboration";
/** Display role for collaboration reviewers (was "RFP Auditor"). */
export const RFP_TEAM_MEMBER_ROLE = "Team Member";
/** Legacy demo role label — still accepted for older sessions. */
const RFP_AUDITOR_ROLE_LEGACY = "RFP Auditor";

export function isRfpTeamMemberRole(role) {
  return role === RFP_TEAM_MEMBER_ROLE || role === RFP_AUDITOR_ROLE_LEGACY;
}

function readRbacUser() {
  try {
    return JSON.parse(localStorage.getItem("rbac_current_user") || "null");
  } catch {
    return null;
  }
}

/** Display name from trial signup / main JUNO login (not collab seed users). */
function getSignedUpDisplayName() {
  const rbac = readRbacUser();
  const fromRbac = String(rbac?.name || rbac?.displayName || "").trim();
  if (fromRbac) return fromRbac;
  const trial = getTrialSession();
  return String(trial?.user?.name || "").trim();
}

/**
 * Collab API still uses seeded credentials; for trial only, overlay the signed-up name.
 */
function withSignedUpIdentity(user) {
  if (!user) return user;
  const trial = getTrialSession();
  const rbac = readRbacUser();
  const isTrial = Boolean(trial?.token || rbac?.isTrialUser);
  if (!isTrial) return user;
  const name = getSignedUpDisplayName();
  if (!name) return user;
  const isPm =
    user.role === "proposal_manager" &&
    (isProjectTeamName(rbac?.team) && rbac?.role === PM_ROLE);
  const isTeamMember =
    user.role === "auditor" &&
    (rbac?.team === RFP_COLLAB_TEAM && isRfpTeamMemberRole(rbac?.role));
  if (!isPm && !isTeamMember) return user;
  if (user.name === name) return user;
  return { ...user, name };
}

/** Matches main JUNO login (LoginPage → rbac_current_user). */
export function isMainAppRfpAuditor() {
  try {
    if (getTrialSession()) return canAccess("collaboration") && !isMainAppProposalManager();
    const u = readRbacUser();
    return u?.team === RFP_COLLAB_TEAM && isRfpTeamMemberRole(u?.role);
  } catch {
    return false;
  }
}

/**
 * After main JUNO login as Team Member, sync collaboration API session.
 * Trial: company-scoped reviewer from trial JWT (never seeded aiyana@juno).
 * Demo: seeded email/password on user record.
 */
export async function ensureRbacAuditorCollabSession() {
  const trial = getTrialSession();
  const rbac = readRbacUser();
  const isTrial = Boolean(trial?.token || rbac?.isTrialUser);

  if (isTrial) {
    // Always re-ensure (in-memory users; stale sessionStorage breaks after restart).
    clearCollabSession();
    if (!isMainAppRfpAuditor()) return null;
    if (!trial?.token) {
      throw new Error("Trial session required — please sign in again");
    }
    const { data } = await rfpCollab.trialAuditorSession();
    if (data.user?.role !== "auditor") {
      throw new Error("Collaboration team member account mismatch");
    }
    saveCollabSession(data.token, data.user);
    return loadCollabSession();
  }

  const existing = loadCollabSession();
  if (existing?.token && existing?.user?.role === "auditor") {
    return existing;
  }
  if (!isMainAppRfpAuditor()) return null;
  const email = String(rbac?.collabEmail || "").trim();
  const password = rbac?.collabPassword;
  if (!email || !password) return null;
  const { data } = await rfpCollab.login(email, password);
  if (data.user?.role !== "auditor") {
    throw new Error("Collaboration team member account mismatch");
  }
  saveCollabSession(data.token, data.user);
  return loadCollabSession();
}

export function isMainAppProposalManager() {
  try {
    const account = getTrialSession();
    if (account) return canAccess("collaboration") &&
      ["proposal manager", "owner", "admin", "administrator", "project manager"].includes(normalizeRole(account.user?.role));
    const u = readRbacUser();
    return isProjectTeamName(u?.team) && u?.role === PM_ROLE;
  } catch {
    return false;
  }
}

/**
 * If the user is logged into JUNO as Proposal Manager, obtain a collaboration API session.
 * Trial: per-tenant isolated PM (empty workspace list) — never the shared jordan@juno demo account.
 * Demo: seeded jordan@juno (unchanged).
 */
export async function ensureProposalManagerCollabSession() {
  const trial = getTrialSession();
  const rbac = readRbacUser();
  const isTrial = Boolean(trial?.token || rbac?.isTrialUser);

  if (isTrial) {
    // Always re-ensure on the server (users are in-memory; stale sessionStorage breaks after Render restarts).
    clearCollabSession();
    if (!isMainAppProposalManager()) return null;
    if (!trial?.token) {
      throw new Error("Trial session required — please sign in again");
    }
    const { data } = await rfpCollab.trialSession();
    if (data.user?.role !== "proposal_manager") {
      throw new Error("Collaboration PM account mismatch");
    }
    saveCollabSession(data.token, data.user);
    // Keep reviewer pool aligned with company roster (User Management + Manage Team)
    try {
      await rfpCollab.syncTrialAuditors();
    } catch (err) {
      console.warn("[rfp-collab] sync trial auditors failed:", err?.message || err);
    }
    return loadCollabSession();
  }

  const existing = loadCollabSession();
  if (existing?.token && existing?.user?.role === "proposal_manager") {
    return existing;
  }
  if (!isMainAppProposalManager()) return null;
  const email = (import.meta.env.VITE_COLLAB_PM_EMAIL || "jordan@juno").trim();
  const password = import.meta.env.VITE_COLLAB_PM_PASSWORD || "pm123";
  const { data } = await rfpCollab.login(email, password);
  if (data.user?.role !== "proposal_manager") {
    throw new Error("Collaboration PM account mismatch");
  }
  saveCollabSession(data.token, data.user);
  return loadCollabSession();
}

export function loadCollabSession() {
  try {
    const raw = sessionStorage.getItem(scopedStorageKey(KEY));
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o?.token || !o?.user) return null;
    const user = withSignedUpIdentity(o.user);
    if (user !== o.user) {
      sessionStorage.setItem(scopedStorageKey(KEY), JSON.stringify({ token: o.token, user }));
    }
    return { token: o.token, user };
  } catch {
    return null;
  }
}

export function saveCollabSession(token, user) {
  sessionStorage.setItem(scopedStorageKey(KEY), JSON.stringify({ token, user: withSignedUpIdentity(user) }));
}

export function clearCollabSession() {
  sessionStorage.removeItem(scopedStorageKey(KEY));
}
