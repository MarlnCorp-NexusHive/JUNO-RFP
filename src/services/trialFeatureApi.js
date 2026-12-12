/**
 * Trial feature store client.
 * Demo has no trial session → callers must not hit these endpoints for demo UI.
 */
import API from "./api.js";
import { getTrialSession, isTrialMode } from "./trialAuthSession.js";
import { accountScope, FEATURE_CAPABILITIES, requireAccess } from "./entitlements.js";

export const TRIAL_FEATURE_KEYS = [
  "workspace",
  "sourceDocs",
  "contentHub",
  "techSolutioning",
  "scoring",
  "winSlide",
  "userManagement",
  "communication",
  "pricing",
  "bidVault",
  "teamCollab",
  "shortlist",
  "applicantFit",
  "manageTeam",
  "compliance",
  "dashboard",
  "awardManagement",
  "projectWorkspace",
  "settings",
  "colorReviews",
  "goNoGo",
];

export function canUseTrialFeatures() {
  return isTrialMode() && !!getTrialSession()?.token;
}

function requireFeature(key) {
  if (!Object.hasOwn(FEATURE_CAPABILITIES, key)) throw Object.assign(new Error("Unknown feature."), { code: "feature_forbidden" });
  requireAccess(FEATURE_CAPABILITIES[key]);
}

export async function fetchTrialFeature(key) {
  requireFeature(key);
  if (!canUseTrialFeatures()) {
    throw new Error("Trial authentication required");
  }
  const res = await API.get(`/trial/features/${encodeURIComponent(key)}`, { timeout: 20_000 });
  return res.data;
}

export async function saveTrialFeature(key, data) {
  requireFeature(key);
  if (!canUseTrialFeatures()) {
    throw new Error("Trial authentication required");
  }
  const res = await API.put(
    `/trial/features/${encodeURIComponent(key)}`,
    { data },
    { timeout: 20_000 },
  );
  return res.data;
}

export async function resetTrialFeature(key) {
  requireFeature(key);
  if (!canUseTrialFeatures()) {
    throw new Error("Trial authentication required");
  }
  const res = await API.delete(`/trial/features/${encodeURIComponent(key)}`, { timeout: 20_000 });
  return res.data;
}

/**
 * Load feature data or return fallbackEmpty when offline / not trial.
 */
export async function loadTrialFeatureData(key, fallbackEmpty = {}) {
  if (!canUseTrialFeatures()) return fallbackEmpty;
  try {
    const result = await fetchTrialFeature(key);
    return result?.data != null ? result.data : fallbackEmpty;
  } catch (error) {
    if (["account_changed", "feature_forbidden"].includes(error.code) || [401, 403].includes(error.response?.status)) throw error;
    return fallbackEmpty;
  }
}

/**
 * Per-key write coalescer so rapid mutations for the same feature key never race
 * out of order and overwrite newer state with older in-flight PUTs.
 */
const inFlightByKey = new Map();
const pendingDataByKey = new Map();
function writeQueueKey(key) {
  return JSON.stringify([accountScope(), getTrialSession()?.token, key]);
}

export async function decideColorReview(pursuitId, action) {
  requireAccess("colorReviews");
  requireAccess("approveReviews");
  if (!["signoff", "withdraw"].includes(action)) throw new Error("Unknown review decision");
  const queueKey = writeQueueKey("colorReviews");
  const writing = inFlightByKey.get(queueKey);
  if (writing && !(await writing)) throw new Error("Review changes could not be saved. Reopen the review and retry.");
  if (queueKey !== writeQueueKey("colorReviews")) throw new Error("Account access changed.");
  const response = await API.post(`/trial/features/colorReviews/${encodeURIComponent(pursuitId)}/${action}`, {});
  return response.data.data;
}

export async function convertAwardToProject(awardId) {
  requireAccess("grantPipeline");
  requireAccess("postAward");
  requireAccess("projectWorkspace");
  const keys = ["grantPipeline", "projectWorkspace"].map(writeQueueKey);
  for (const key of keys) {
    const writing = inFlightByKey.get(key);
    if (writing && !(await writing)) throw new Error("Changes could not be saved. Reopen the award and retry.");
  }
  if (keys[0] !== writeQueueKey("grantPipeline")) throw new Error("Account access changed.");
  const res = await API.post(`/trial/features/grantPipeline/${encodeURIComponent(awardId)}/project`, {});
  return res.data.projectId;
}

/**
 * Persist feature data for trial tenants. No-op when not in trial mode.
 */
export async function persistTrialFeatureData(key, data) {
  if (!canUseTrialFeatures()) return null;
  const scope = accountScope();
  const queueKey = writeQueueKey(key);
  if (inFlightByKey.has(queueKey)) {
    pendingDataByKey.set(queueKey, data);
    return null;
  }
  let finish;
  inFlightByKey.set(queueKey, new Promise(resolve => { finish = resolve; }));
  let current = data;
  let lastResult = null;
  try {
    while (true) {
      try {
        lastResult = await saveTrialFeature(key, current);
      } catch (err) {
        console.warn(`[trial-features] save failed (${key}):`, err?.message || err);
        lastResult = null;
      }
      if (!pendingDataByKey.has(queueKey) || scope !== accountScope() ||
          queueKey !== writeQueueKey(key)) break;
      current = pendingDataByKey.get(queueKey);
      pendingDataByKey.delete(queueKey);
    }
    return lastResult;
  } finally {
    pendingDataByKey.delete(queueKey);
    inFlightByKey.delete(queueKey);
    finish(lastResult);
  }
}
