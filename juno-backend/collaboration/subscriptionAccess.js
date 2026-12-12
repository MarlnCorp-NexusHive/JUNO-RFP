import { createHash } from "node:crypto";
import { store } from "./store.js";
import { loadTrialDb, publicUser, resolveSession } from "../trial/tenantStore.js";
import { userEntitlements } from "../trial/authMiddleware.js";
import { hasCapability, normalizeRole } from "../planPolicy.js";

const digest = value => createHash("sha256").update(value).digest("hex");
export const isWorkspaceManager = role => ["proposal manager", "owner", "admin", "administrator", "project manager"].includes(normalizeRole(role));

export function bindAccountSession(token, req) {
  const session = store.sessionsByToken.get(token);
  session.accountSessionHash = digest(req.trialToken);
}

// Keep the oldest purchased slots usable. Excess workspaces remain intact for reactivation.
export function activeWorkspaceIds(entitlements) {
  const max = entitlements?.limits?.maxWorkspaces;
  if (!Number.isSafeInteger(max)) return null;
  return new Set([...store.workspaces.values()].filter(ws => {
    const owner = store.usersById.get(ws.createdBy);
    return (owner?.rawTenantId || owner?.tenantId) === entitlements.tenantId;
  }).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.id.localeCompare(b.id))
    .slice(0, max).map(ws => ws.id));
}

export function checkWorkspaceSlot(req, res, next, workspaceId) {
  if (req.activeWorkspaceIds && !req.activeWorkspaceIds.has(workspaceId))
    return res.status(403).json({ code: "workspace_unavailable", error: "Workspace outside your organization or subscription limit" });
  return next();
}

export function authorizeCollabScope(req, res, next) {
  if (!req.user.tenantId && !req.userId.includes("_trial_")) return next(); // seeded demo
  const token = req.headers.authorization?.slice(7).trim() || req.query?.token;
  const hash = store.sessionsByToken.get(token)?.accountSessionHash;
  const parent = hash && loadTrialDb().sessions.find(s => typeof s.token === "string" && digest(s.token) === hash);
  const resolved = parent && resolveSession(parent.token);
  const collabUser = store.usersById.get(req.userId);
  if (!resolved?.user || (collabUser.rawTenantId || collabUser.tenantId) !== resolved.tenant.id ||
    (collabUser.role === "auditor" && collabUser.email.toLowerCase() !== resolved.user.email.toLowerCase()))
    return res.status(401).json({ code: "collaboration_reauthentication_required", error: "Refresh your workspace session" });
  req.entitlements = userEntitlements(resolved.user, resolved.tenant);
  req.trialUser = publicUser(resolved.user);
  req.trialTenantFull = resolved.tenant;
  req.tenantId = resolved.tenant.id;
  delete req.trialAuthError;
  if (!hasCapability(req.entitlements, "collaboration") ||
    (req.user.role === "proposal_manager" && !isWorkspaceManager(resolved.user.role)))
    return res.status(403).json({ error: "Workspace role is not permitted", code: "workspace_forbidden" });
  req.canStreamWorkspace = id => {
    try {
      if (!store.sessionsByToken.has(token)) return false;
      const current = resolveSession(parent.token);
      if (!current?.user || current.tenant.id !== resolved.tenant.id || !isWorkspaceManager(current.user.role)) return false;
      const e = userEntitlements(current.user, current.tenant);
      const slots = activeWorkspaceIds(e);
      return hasCapability(e, "collaboration") && (!slots || slots.has(id));
    } catch { return false; }
  };
  req.activeWorkspaceIds = activeWorkspaceIds(req.entitlements);
  return req.body?.workspaceId ? checkWorkspaceSlot(req, res, next, req.body.workspaceId) : next();
}

export function requireWorkspaceManager(req, res, next) {
  return isWorkspaceManager(req.trialUser?.role) ? next() : res.status(403).json({ code: "workspace_forbidden", error: "Manager role required" });
}
