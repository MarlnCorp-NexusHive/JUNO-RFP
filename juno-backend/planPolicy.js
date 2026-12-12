// Browser-safe commercial policy. Authentication and subscription lookup stay server-side.
const team = ["workspace", "grantDiscovery", "grantPipeline", "compliance", "drafting",
  "collaboration", "versionHistory", "exportDocx", "exportPdf", "sageAi"];
const professional = [...team, "colorReviews", "approveReviews", "scoring", "pricing", "inbox",
  "winLossAnalytics", "exportPptx"];
const enterprise = [...professional, "postAward", "projectWorkspace", "executiveDashboard",
  "teamCalendar", "multipleWorkspaces"];
export const PLAN_FEATURES = Object.freeze({
  team: Object.freeze(team), professional: Object.freeze(professional),
  enterprise_pro: Object.freeze(enterprise), custom: enterprise,
});
export const CUSTOM_FEATURES = Object.freeze(["customWorkflows", "customFields", "customApprovals",
  "customReports", "crmIntegration", "erpIntegration", "accountingIntegration", "customBranding",
  "customTemplates", "customDocumentFormats"]);
export const LIMIT_KEYS = Object.freeze(["maxWorkspaces", "aiDailyLimit", "aiMonthlyLimit"]);
export const PRODUCT_ROUTES = Object.freeze(Object.fromEntries(Object.entries({
  pricing: ["/pricing"],
  inbox: ["/communication/ai"],
  winLossAnalytics: ["/pursuit/ai/suggest-bid-vault"],
  scoring: ["/pursuit/ai/parse-scoring"],
  exportPptx: ["/generate-slide-deck", "/pursuit/ai/draft-win-slide"],
  executiveDashboard: ["/pursuit/ai/dashboard-insights"],
  teamCalendar: ["/calendar"],
  exportDocx: ["/export-document", "/export-document-styled", "/generate-work-document",
    "/generate-rfp-document", "/workspace/email-document", "/workspace/email-status"],
  workspace: ["/workspace-document", "/get-tables", "/extract-structured-data"],
  grantDiscovery: ["/grants", "/company-intelligence-remote", "/competitive-intelligence-enrich"],
  sageAi: ["/test-ai", "/generate-answer", "/ask-with-file", "/ask-with-context", "/extract-dates",
    "/extract-qas", "/structure-rfp-requirements", "/generate-company-profile", "/technical-solution", "/sage"],
}).map(([k, paths]) => [k, Object.freeze(paths)])));
export function isProtectedProductPath(url) {
  const path = String(url || "").split(/[?#]/)[0].toLowerCase();
  return Object.values(PRODUCT_ROUTES).some(paths => paths.some(p => path === p || path.startsWith(`${p}/`)));
}
export const FEATURE_CAPABILITIES = Object.freeze({
  workspace: "workspace", sourceDocs: "workspace", contentHub: "drafting", techSolutioning: "drafting",
  scoring: "scoring", winSlide: "exportPptx", userManagement: "workspace", communication: "inbox",
  pricing: "pricing", bidVault: "winLossAnalytics", teamCollab: "collaboration", shortlist: "grantDiscovery",
  applicantFit: "grantDiscovery", manageTeam: "collaboration", compliance: "compliance",
  dashboard: "executiveDashboard", awardManagement: "postAward", projectWorkspace: "projectWorkspace",
  grantPipeline: "grantPipeline", documentVersions: "versionHistory", settings: "workspace",
  activity: "collaboration", colorReviews: "colorReviews", goNoGo: "workspace",
});
export function normalizeRole(role) {
  return typeof role === "string" ? role.trim().toLowerCase().replace(/[_-]/g, " ") : "";
}
const managers = ["proposal manager", "admin", "administrator", "owner"];
export const canManageBilling = role => managers.includes(normalizeRole(role));
const recognized = [...managers, "auditor", "reviewer", "approver", "writer", "contributor",
  "pricing manager", "finance", "project manager", "executive"];
export function roleAllows(role, feature) {
  const r = normalizeRole(role);
  if (!recognized.includes(r)) return false;
  if (feature === "approveReviews") return [...managers, "approver"].includes(r);
  if (feature === "pricing") return [...managers, "finance", "pricing manager"].includes(r);
  if (["postAward", "projectWorkspace", "multipleWorkspaces"].includes(feature))
    return [...managers, "project manager"].includes(r);
  if (feature === "executiveDashboard") return [...managers, "executive", "project manager"].includes(r);
  return true;
}

export function validSubscription(sub) {
  if (!sub || typeof sub !== "object" || Array.isArray(sub) || typeof sub.plan !== "string" ||
      !Object.hasOwn(PLAN_FEATURES, sub.plan) || sub.status !== "active") return false;
  if (sub.features !== undefined && (!Array.isArray(sub.features) ||
      !sub.features.every(f => typeof f === "string" && (PLAN_FEATURES[sub.plan].includes(f) ||
        (sub.plan === "custom" && CUSTOM_FEATURES.includes(f)))))) return false;
  return sub.limits === undefined || (sub.limits !== null && typeof sub.limits === "object" &&
    !Array.isArray(sub.limits) && Object.entries(sub.limits).every(([k, v]) =>
      LIMIT_KEYS.includes(k) && Number.isSafeInteger(v) && v >= 0));
}

// Only an explicitly absent ledger record is eligible for the legacy trial allowance.
export function resolveEntitlements(subscription, user, tenant) {
  const tenantId = tenant?.id;
  const scope = { tenantId, role: user?.role };
  const denied = { ...scope, plan: null, status: "unavailable", features: [], limits: {} };
  if (!user?.id || !tenantId || user.tenantId !== tenantId) return denied;
  const trial = subscription === null;
  if (!trial && (!validSubscription(subscription) ||
      (Object.hasOwn(subscription, "tenantId") && subscription.tenantId !== tenantId))) return denied;
  const plan = trial ? (tenant.permanent || tenant.neverExpires ? "walkthrough" : "trial") : subscription.plan;
  const base = trial ? enterprise : PLAN_FEATURES[plan];
  const features = [...new Set([...base, ...(trial ? [] : subscription.features || [])])]
    .filter(f => roleAllows(user.role, f));
  const limits = { ...(base.includes("multipleWorkspaces") ? {} : { maxWorkspaces: 1 }),
    ...(trial ? {} : subscription.limits) };
  if (!base.includes("multipleWorkspaces")) limits.maxWorkspaces = Math.min(1, limits.maxWorkspaces);
  return { ...scope, plan, status: "active", features, limits };
}

export function hasCapability(entitlements, capability) {
  return entitlements?.status === "active" && Array.isArray(entitlements.features)
    && entitlements.features.includes(capability);
}
