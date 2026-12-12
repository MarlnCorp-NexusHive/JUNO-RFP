import { resolveCollabToken, store } from "../collaboration/store.js";
import { activeWorkspaceIds, isWorkspaceManager } from "../collaboration/subscriptionAccess.js";
import { PRODUCT_ROUTES, resolveEntitlements } from "../planPolicy.js";
import { requireCapability } from "./authMiddleware.js";
import { migrateLegacyCollabDocument } from "../workspaceDocumentService.js";

// Separate static credentials for the existing collaboration demo can only access the demo
// namespace. Never treat a missing/invalid credential or a tenant collaboration token as demo.
export function attachDemoAccess(req, _res, next) {
  if (!req.trialUser) {
    const bearer = /^Bearer (cs_\w+)$/i.exec(req.get("authorization") || "")?.[1];
    const demo = bearer && resolveCollabToken(bearer);
    if (demo && !demo.tenantId && !demo.rawTenantId && !demo.id.includes("_trial_")) {
      req.demoAccess = resolveEntitlements(null, { ...demo, tenantId: "demo" }, { id: "demo", permanent: true });
    }
  }
  next();
}

export function protectProductRoutes(app) {
  for (const [capability, paths] of Object.entries(PRODUCT_ROUTES)) {
    app.use(paths, attachDemoAccess, (req, res, next) => {
      if (req.demoAccess?.features.includes(capability)) {
        delete req.trialAuthError;
        return next();
      }
      return requireCapability(capability)(req, res, next);
    });
  }
  app.use(["/workspace-document/:workspaceId", "/get-tables/:workspaceId",
    "/export-document/:workspaceId", "/export-document-styled/:workspaceId",
    "/workspace/email-document", "/extract-structured-data"], (req, res, next) => {
    const raw = req.params.workspaceId || req.body?.workspaceId;
    if (!raw) return next();
    const id = String(raw).replace(/^collab_/, "");
    const ws = store.workspaces.get(id);
    if (!ws && !String(raw).startsWith("collab_")) return next(); // company-shared RFP, namespaced below
    const owner = ws && store.usersById.get(ws.createdBy);
    const scope = owner?.rawTenantId || owner?.tenantId || null;
    const active = activeWorkspaceIds(req.entitlements);
    if (!owner || scope !== (req.tenantId || null) || (active && !active.has(id)) ||
        !isWorkspaceManager(req.trialUser?.role || req.demoAccess?.role))
      return res.status(403).json({ code: "workspace_forbidden", error: "No access to this workspace document" });
    migrateLegacyCollabDocument(String(raw), scopedWorkspaceKey(req, raw));
    return next();
  });
}

export function scopedWorkspaceKey(req, workspaceId) {
  // Delimit tenant and user-controlled workspace id; no lookup by bare (legacy) id.
  return `scope:${req.tenantId || "demo"}:${workspaceId}`;
}
