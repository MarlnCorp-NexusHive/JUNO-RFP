import { Router } from "express";
import { randomUUID } from "node:crypto";
import { denyCapability, requireCapability, requireTrialAuth } from "./authMiddleware.js";
import { FEATURE_CAPABILITIES, hasCapability } from "../planPolicy.js";
import { applyReviewDecision, guardReviewReplace } from "./reviewAuthorization.js";
import {
  FEATURE_KEYS,
  deleteTenantFeature,
  getTenantFeature,
  isValidFeatureKey,
  putTenantFeature,
} from "./featureStore.js";

const router = Router();

// These server-maintained snapshots contain assignments, file handles or audit identities.
// Access them through the dedicated, scoped collaboration/document/activity endpoints.
const managed = new Set(["teamCollab", "documentVersions", "activity", "settings"]);
router.get("/keys", requireTrialAuth, (req, res) => {
  res.json({ keys: FEATURE_KEYS.filter(k => !managed.has(k) && hasCapability(req.entitlements, FEATURE_CAPABILITIES[k])) });
});

router.use("/:key", requireTrialAuth, (req, res, next) => {
  const { key } = req.params;
  if (!isValidFeatureKey(key)) return res.status(400).json({ code: "invalid_feature_key", error: "Unknown feature key" });
  if (managed.has(key)) return res.status(403).json({ code: "managed_feature", error: "Use the dedicated feature API" });
  const capability = FEATURE_CAPABILITIES[key];
  if (!hasCapability(req.entitlements, capability)) return denyCapability(res, capability);
  return next();
});

for (const action of ["signoff", "withdraw"]) {
  router.post(`/colorReviews/:pursuitId/${action}`, requireCapability("approveReviews"), (req, res) => {
    try {
      const current = getTenantFeature(req.tenantId, "colorReviews");
      const data = applyReviewDecision(current.data, req.params.pursuitId, action, req.trialUser, req.body?.note, req.entitlements);
      return res.json({ ok: true, ...(data === current.data ? current : putTenantFeature(req.tenantId, "colorReviews", data)) });
    } catch (err) {
      return res.status(err.status || 500).json({ code: err.code, error: err.message });
    }
  });
}

// Both feature records reside in the same tenant snapshot and flush together.
// No awaits between checking the link and recording it: retries reuse the first project.
router.post("/grantPipeline/:awardId/project", requireCapability("postAward"), requireCapability("projectWorkspace"), (req, res) => {
  const pipeline = getTenantFeature(req.tenantId, "grantPipeline").data;
  const award = pipeline?.items?.find?.(item => item?.id === req.params.awardId);
  if (!award) return res.status(404).json({ error: "Award not found." });
  if (award.stage !== "awarded") return res.status(409).json({ error: "Only awarded opportunities can become projects." });
  const workspace = getTenantFeature(req.tenantId, "projectWorkspace").data;
  if (!Array.isArray(workspace?.projects)) return res.status(409).json({ error: "Project workspace could not be loaded." });
  if (award.pid) {
    if (!workspace.projects.some(p => p?.id === award.pid)) return res.status(409).json({ error: "Linked project no longer exists." });
    return res.json({ projectId: award.pid });
  }
  const today = new Date();
  const project = {
    id: `proj_${randomUUID()}`, name: String(award.name || "Untitled project"), funder: String(award.funder || ""),
    amount: Math.max(0, Math.round(Number(award.awd ?? award.req) || 0)), kind: "Award",
    start: today.toISOString().slice(0, 10), end: new Date(+today + 365 * 86400000).toISOString().slice(0, 10),
    pm: req.trialUser.name || req.trialUser.email,
  };
  putTenantFeature(req.tenantId, "projectWorkspace", { ...workspace, projects: [project, ...workspace.projects] });
  putTenantFeature(req.tenantId, "grantPipeline", { ...pipeline,
    items: pipeline.items.map(item => item === award ? { ...item, pid: project.id } : item) });
  return res.status(201).json({ projectId: project.id });
});

router.get("/:key", (req, res) => {
  try {
    const key = String(req.params.key || "");
    const result = getTenantFeature(req.tenantId, key);
    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to load feature" });
  }
});

router.put("/:key", (req, res) => {
  try {
    const key = String(req.params.key || "");
    const data = req.body?.data !== undefined ? req.body.data : req.body;
    if (key === "colorReviews") guardReviewReplace(getTenantFeature(req.tenantId, key).data, data, req.entitlements);
    const result = putTenantFeature(req.tenantId, key, data);
    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(err.status || 500).json({ code: err.code, error: err.message || "Failed to save feature" });
  }
});

router.delete("/:key", (req, res) => {
  try {
    const key = String(req.params.key || "");
    if (key === "colorReviews") guardReviewReplace(getTenantFeature(req.tenantId, key).data, { pursuits: [] }, req.entitlements);
    const result = deleteTenantFeature(req.tenantId, key);
    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(err.status || 500).json({ code: err.code, error: err.message || "Failed to reset feature" });
  }
});

export default router;
