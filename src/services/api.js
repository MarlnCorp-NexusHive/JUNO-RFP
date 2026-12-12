import axios from "axios";
import { endTabSession, validateTabSession } from "./tabSessionManager.js";
import { accountScope, requireAccess } from "./entitlements.js";
import { getTrialSession } from "./trialAuthSession.js";
import { isProtectedProductPath } from "../../juno-backend/planPolicy.js";

/* ================= BASE API ================= */

/**
 * Dev: empty base URL → requests go to the Vite dev origin and are proxied to the backend (vite.config.js).
 * Prod: set VITE_API_URL to your API origin, or default to localhost:3000 for local preview.
 */
function resolveApiBaseUrl() {
  // In local development always use same-origin + Vite proxy.
  // This avoids stale/wrong VITE_API_URL values causing 404 HTML pages like "Cannot POST ...".
  if (import.meta.env.DEV) return "";
  const fromEnv = (import.meta.env.VITE_API_URL ?? "").trim().replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  if (import.meta.env.PROD && typeof console !== "undefined") {
    console.warn(
      "[JUNO] VITE_API_URL is not set. Production API calls use http://localhost:3000, which fails on Netlify and other hosts. Set VITE_API_URL to your deployed juno-backend origin and redeploy.",
    );
  }
  // Fallback for local preview builds.
  return "http://localhost:3000";
}

const API = axios.create({
  baseURL: resolveApiBaseUrl(),
  /** Styled export + AI generation can run for several minutes. */
  timeout: 600_000,
});

// Product endpoints now also authenticate demo requests. Exchange credentials only
// for a signed-in local demo user; a missing/expired account must never fall back to demo.
let demoAuth;
const transport = axios.getAdapter(API.defaults.adapter);
API.defaults.adapter = async config => {
  if (config.accountScope || !isProtectedProductPath(config.url) || config.headers.Authorization) return transport(config);
  const validation = validateTabSession();
  if (!validation.valid) return transport(config);
  const user = JSON.parse(localStorage.getItem("rbac_current_user") || "null");
  if (!user || user.isTrialUser || accountScope()) throw new Error("Please sign in again.");
  const pm = user.role === "Proposal Manager";
  const email = user.collabEmail || (pm ? (import.meta.env.VITE_COLLAB_PM_EMAIL || "jordan@juno") : "aiyana@juno");
  const password = user.collabPassword || (pm ? (import.meta.env.VITE_COLLAB_PM_PASSWORD || "pm123") : "aud123");
  if (!email || !password) return transport(config);
  const id = validation.session.sessionId;
  if (demoAuth?.id !== id) {
    demoAuth = { id, promise: axios.post("/rfp-collab/auth/login", { email, password },
      { baseURL: API.defaults.baseURL, timeout: 20_000 }).then(r => r.data.token) };
  }
  try {
    const token = await demoAuth.promise;
    if (validateTabSession().session?.sessionId !== id || accountScope()) throw new Error("Account changed.");
    config.headers.Authorization = `Bearer ${token}`;
    return await transport(config);
  } catch (error) {
    if (demoAuth?.id === id && (!error.response || error.response.status === 401)) demoAuth = null;
    throw error;
  }
};

API.interceptors.request.use((config) => {
  config.accountScope = accountScope();
  config.accountToken = getTrialSession()?.token;
  try {
    const url = String(config.url || "");
    // Collab uses its own Bearer tokens — except trial bootstrap/sync endpoints, which need the trial JWT.
    const isTrialCollabBootstrap =
      url.includes("/rfp-collab/auth/trial-session") ||
      url.includes("/rfp-collab/auth/sync-trial-auditors") ||
      url.includes("/rfp-collab/auth/trial-auditor-session");
    if (url.includes("/rfp-collab") && !isTrialCollabBootstrap) return config;
    const raw = localStorage.getItem("juno_trial_session");
    if (!raw) return config;
    const session = JSON.parse(raw);
    if (session?.token) {
      config.headers = config.headers || {};
      if (!config.headers.Authorization) {
        config.headers.Authorization = `Bearer ${session.token}`;
      }
    }
  } catch {
    /* ignore */
  }
  return config;
}, undefined, { synchronous: true });

API.interceptors.response.use((response) => {
  if (response.config?.accountScope !== accountScope() || response.config?.accountToken !== getTrialSession()?.token) {
    throw Object.assign(new Error("Account access changed during request."), { code: "account_changed" });
  }
  try {
    const method = String(response?.config?.method || "").toLowerCase();
    const url = String(response?.config?.url || "");
    if (
      ["post", "put", "patch", "delete"].includes(method) &&
      !url.includes("/trial/auth") &&
      typeof window !== "undefined" &&
      localStorage.getItem("juno_trial_session")
    ) {
      if (method === "post" && !url.includes("/trial/settings")) {
        window.dispatchEvent(new CustomEvent("juno:ai-usage-updated"));
      }
      if (!url.includes("/trial/activity")) {
        window.dispatchEvent(new CustomEvent("juno:activity-updated"));
      }
    }
  } catch {
    /* ignore */
  }
  return response;
});

/** DOCX is a ZIP (PK…). If the server returned JSON/HTML, surface it as a normal Error. */
async function assertBlobIsDocxOrThrow(response, label) {
  const blob = response.data;
  if (!(blob instanceof Blob)) {
    throw new Error(`${label}: invalid response`);
  }
  const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  const looksLikeZip = head[0] === 0x50 && head[1] === 0x4b;
  if (!looksLikeZip) {
    const text = await blob.text();
    let msg = text.slice(0, 2000);
    try {
      const j = JSON.parse(text);
      if (typeof j?.error === "string") msg = j.error;
    } catch {
      /* HTML or plain text */
    }
    throw new Error(`${label}: ${msg.slice(0, 800)}`);
  }
  return blob;
}

/* ================= BASIC AI ================= */
export const generateAnswer = async (question, options = {}) => {
  const libraryContext =
    typeof options?.libraryContext === "string" ? options.libraryContext : "";
  const res = await API.post("/generate-answer", {
    question,
    ...(libraryContext ? { libraryContext } : {}),
  });
  return res.data.answer;
};

/* ================= RFP STRUCTURING ================= */
export const structureRfpRequirementsWithAi = async (text) => {
  const res = await API.post("/structure-rfp-requirements", { text });
  return res.data;
};

/* ================= CONTEXT ================= */
export const askWithContext = async (question, document) => {
  const res = await API.post("/ask-with-context", {
    question,
    document,
  });
  return res.data.answer;
};

/* ================= COMMUNICATION AI ================= */
export const draftCommunicationKickoff = async (payload) => {
  const res = await API.post("/communication/ai/draft-kickoff", payload || {}, {
    timeout: 60_000,
  });
  return res.data;
};

export const summarizeCommunicationThread = async (payload) => {
  const res = await API.post("/communication/ai/summarize", payload || {}, {
    timeout: 60_000,
  });
  return res.data;
};

export const coachCommunicationReply = async (payload) => {
  const res = await API.post("/communication/ai/reply-coach", payload || {}, {
    timeout: 60_000,
  });
  return res.data;
};

/* ================= PRICING AI ================= */
export const suggestPricingRates = async (payload) => {
  const res = await API.post("/pricing/ai/suggest-rates", payload || {}, {
    timeout: 60_000,
  });
  return res.data;
};

export const estimatePricingHours = async (payload) => {
  const res = await API.post("/pricing/ai/estimate-hours", payload || {}, {
    timeout: 60_000,
  });
  return res.data;
};

export const pricingRiskNote = async (payload) => {
  const res = await API.post("/pricing/ai/risk-note", payload || {}, {
    timeout: 60_000,
  });
  return res.data;
};

/* ================= PURSUIT LIFECYCLE AI ================= */
export const suggestBidVaultFromSources = async (payload) => {
  const res = await API.post("/pursuit/ai/suggest-bid-vault", payload || {}, {
    timeout: 90_000,
  });
  return res.data;
};

export const parseScoringDebriefAi = async (payload) => {
  const res = await API.post("/pursuit/ai/parse-scoring", payload || {}, {
    timeout: 90_000,
  });
  return res.data;
};

export const draftWinSlideAi = async (payload) => {
  const res = await API.post("/pursuit/ai/draft-win-slide", payload || {}, {
    timeout: 90_000,
  });
  return res.data;
};

export const extractDashboardInsightsFromDocument = async (payload) => {
  const res = await API.post("/pursuit/ai/dashboard-insights", payload || {}, {
    timeout: 180_000,
  });
  return res.data;
};

/* ================= COMPANY INTELLIGENCE ================= */
export const fetchCompanyIntelligenceRemote = async ({ query }) => {
  const res = await API.post("/company-intelligence-remote", { query });
  return res.data;
};

/* ================= COMPETITIVE INTELLIGENCE ================= */
export const enrichCompetitiveIntelligence = async ({ companyName, segment }) => {
  const res = await API.post("/competitive-intelligence-enrich", {
    companyName,
    segment: segment ?? "",
  });
  return res.data;
};

/* ================= COMPANY PROFILE ================= */
export const generateCompanyProfile = async (payload) => {
  const res = await API.post("/generate-company-profile", {
    companyName: payload.companyName ?? "",
    companyWebsite: payload.companyWebsite ?? "",
    companyText: payload.companyText ?? "",
  });
  return res.data;
};

/* ================= FILE UPLOAD ================= */
export const askWithFile = async (file, question) => {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("question", question);

  const res = await API.post("/ask-with-file", formData);

  return res.data.answer;
};

/* ================= RFP IMPORTANT DATES ================= */
export const extractImportantDatesFromDocument = async (document) => {
  const res = await API.post("/extract-dates", { document });
  return res.data;
};

export const extractQaLibraryFromDocument = async (document) => {
  const res = await API.post("/extract-qas", { document }, { timeout: 600_000 });
  return res.data;
};

/** Tables + figures from RFP text; optional workspaceId + documentId persist server-side (in-memory). */
export const extractStructuredRfpData = async (document, options = {}) => {
  const { workspaceId, documentId, skipAi } = options;
  const res = await API.post("/extract-structured-data", {
    document,
    ...(workspaceId != null ? { workspaceId } : {}),
    ...(documentId != null ? { documentId } : {}),
    ...(skipAi != null ? { skipAi } : {}),
  });
  return res.data;
};

export const getStructuredTablesForWorkspace = async (workspaceId) => {
  const res = await API.get(`/get-tables/${encodeURIComponent(workspaceId)}`);
  return res.data;
};

/* ================= WORKSPACE DOCUMENT MODEL ================= */
export const seedWorkspaceDocument = async (workspaceId, payload) => {
  const res = await API.post(`/workspace-document/${encodeURIComponent(workspaceId)}/seed`, payload);
  return res.data;
};

export const saveWorkspaceDocument = async (workspaceId, document) => {
  const res = await API.post(`/workspace-document/${encodeURIComponent(workspaceId)}`, { document });
  return res.data;
};

export const getWorkspaceDocument = async (workspaceId) => {
  const res = await API.get(`/workspace-document/${encodeURIComponent(workspaceId)}`);
  return res.data;
};

export const exportWorkspaceDocument = async (workspaceId) => {
  requireAccess("exportDocx");
  const res = await API.get(`/export-document/${encodeURIComponent(workspaceId)}`, {
    responseType: "blob",
  });
  return assertBlobIsDocxOrThrow(res, "Export document");
};

/** Marln DXC-styled template merge (OpenAI + OOXML) — same path as plain export + ?style=styled (proxies reliably). Optional: issuerName = workspace-linked client for template placeholders. */
export const exportWorkspaceDocumentStyled = async (workspaceId, issuerDisplayName) => {
  requireAccess("exportDocx");
  const q = new URLSearchParams();
  q.set("style", "styled");
  const name = typeof issuerDisplayName === "string" ? issuerDisplayName.trim() : "";
  if (name) q.set("issuerName", name);
  const res = await API.get(
    `/export-document/${encodeURIComponent(workspaceId)}?${q.toString()}`,
    { responseType: "blob" },
  );
  return assertBlobIsDocxOrThrow(res, "Styled export");
};

/** Whether Resend is configured on the backend. */
export const getWorkspaceEmailStatus = async () => {
  const res = await API.get("/workspace/email-status");
  return res.data;
};

/**
 * Email an original Workspace upload or a completed export (simple/styled DOCX).
 * @param {{
 *   to: string,
 *   subject?: string,
 *   message?: string,
 *   senderName?: string,
 *   kind: "original"|"simple"|"styled",
 *   workspaceId?: string,
 *   filename?: string,
 *   contentBase64?: string,
 *   contentType?: string,
 *   issuerName?: string,
 * }} payload
 */
export const emailWorkspaceDocument = async (payload) => {
  if (payload?.kind !== "original") requireAccess("exportDocx");
  const res = await API.post("/workspace/email-document", payload || {}, {
    timeout: 120_000,
  });
  return res.data;
};

async function errorMessageFromBlobResponse(blob, fallback) {
  if (!(blob instanceof Blob)) return fallback;
  const text = await blob.text();
  try {
    const j = JSON.parse(text);
    if (typeof j?.error === "string") return j.error;
  } catch {
    /* HTML or plain text */
  }
  if (/Cannot POST \/generate-slide-deck/i.test(text)) {
    return "Slide deck API is not running. Restart juno-backend (node index.js) and try again.";
  }
  return text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400) || fallback;
}

/* ================= SLIDE DECK (Content Hub) ================= */
export const generateSlideDeck = async ({ question, content, issuerName }) => {
  requireAccess("exportPptx");
  let res;
  try {
    res = await API.post(
      "/generate-slide-deck",
      { question, content, issuerName },
      { responseType: "blob" },
    );
  } catch (err) {
    const msg = await errorMessageFromBlobResponse(
      err?.response?.data,
      err?.message || "Slide deck request failed",
    );
    throw new Error(msg);
  }
  const blob = res.data;
  if (!(blob instanceof Blob)) {
    throw new Error("Slide deck: invalid response");
  }
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (head[0] !== 0x50 || head[1] !== 0x4b) {
    throw new Error(await errorMessageFromBlobResponse(blob, "Server did not return a PowerPoint file"));
  }
  const slideCount = res.headers?.["x-slide-count"];
  const disposition = res.headers?.["content-disposition"] || "";
  const fnMatch = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
  const filename = fnMatch
    ? decodeURIComponent(fnMatch[1].replace(/"/g, "").trim())
    : "content-hub-deck.pptx";
  return { blob, filename, slideCount: slideCount ? Number(slideCount) : null };
};

/* ================= WORK DOCUMENT (Content Hub) ================= */
export const generateWorkDocument = async ({ question, content, issuerName }) => {
  requireAccess("exportDocx");
  let res;
  try {
    res = await API.post(
      "/generate-work-document",
      { question, content, issuerName },
      { responseType: "blob" },
    );
  } catch (err) {
    const msg = await errorMessageFromBlobResponse(
      err?.response?.data,
      err?.message || "Work document request failed",
    );
    throw new Error(msg);
  }
  await assertBlobIsDocxOrThrow(res, "Work document");
  const blob = res.data;
  const disposition = res.headers?.["content-disposition"] || "";
  const fnMatch = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
  const filename = fnMatch
    ? decodeURIComponent(fnMatch[1].replace(/"/g, "").trim())
    : "content-hub-work-doc.docx";
  return { blob, filename };
};

/* ================= TECHNICAL SOLUTIONING ================= */
export const extractTechnicalReferencePatterns = async (assets) => {
  const res = await API.post("/technical-solution/extract-patterns", { assets });
  return res.data;
};

export const generateTechnicalSolutionDesign = async (payload) => {
  const res = await API.post("/technical-solution/generate-design", payload);
  return res.data;
};

/* ================= US FEDERAL GRANTS (Grants.gov) ================= */
export const searchFederalGrants = async (params = {}) => {
  const res = await API.post("/grants/search", params);
  return res.data;
};

export const fetchFederalGrantOpportunity = async (opportunityId) => {
  const res = await API.post("/grants/opportunity", { opportunityId });
  return res.data;
};

/** Live private foundations (ProPublica) or state/local-eligible Grants.gov opportunities */
export const searchAltGrants = async (params = {}) => {
  const res = await API.post("/grants/alt/search", params);
  return res.data;
};

/** Phase A free US sources */
export const searchUsaSpending = async (params = {}) => {
  const res = await API.post("/grants/usaspending/search", params);
  return res.data;
};

export const searchSbir = async (params = {}) => {
  const res = await API.post("/grants/sbir/search", params);
  return res.data;
};

export const searchNihReporter = async (params = {}) => {
  const res = await API.post("/grants/nih/search", params);
  return res.data;
};

export const searchNsfAwards = async (params = {}) => {
  const res = await API.post("/grants/nsf/search", params);
  return res.data;
};

export const searchCaGrants = async (params = {}) => {
  const res = await API.post("/grants/ca/search", params);
  return res.data;
};

export const searchFac = async (params = {}) => {
  const res = await API.post("/grants/fac/search", params);
  return res.data;
};

export const searchAssistanceListings = async (params = {}) => {
  const res = await API.post("/grants/assistance-listings/search", params);
  return res.data;
};

/** Grant Pursuit Brief — generate once, shared disk cache */
export const getGrantBrief = async (payload = {}) => {
  const res = await API.post("/grants/brief/get", payload, { timeout: 180_000 });
  return res.data;
};

export const regenerateGrantBrief = async (payload = {}) => {
  const res = await API.post("/grants/brief/regenerate", payload, { timeout: 180_000 });
  return res.data;
};

export const fetchCachedGrantBrief = async (key) => {
  const res = await API.get("/grants/brief", { params: { key } });
  return res.data;
};

/* ================= US PHILANTHROPIC GRANTMAKERS ================= */
export const fetchUsPhilanthropicDirectory = async ({ q } = {}) => {
  const res = await API.get("/grants/philanthropic/directory", {
    params: q ? { q } : {},
    timeout: 20_000,
  });
  return res.data;
};

export const fetchUsPhilanthropicOpportunities = async ({ funderId, forceRefresh = false } = {}) => {
  const res = await API.post(
    "/grants/philanthropic/opportunities",
    { funderId, forceRefresh },
    { timeout: 90_000 },
  );
  return res.data;
};

/** Trial tenants: change own password (requires Bearer trial token) */
export const changeTrialPassword = async ({ currentPassword, newPassword } = {}) => {
  const res = await API.post("/trial/auth/change-password", { currentPassword, newPassword });
  return res.data;
};

export const signupTrial = async (payload) => {
  const res = await API.post("/trial/auth/signup", payload, { timeout: 20_000 });
  return res.data;
};

export const confirmTrialEmail = async (token) => {
  const res = await API.post("/trial/auth/confirm", { token }, { timeout: 15_000 });
  return res.data;
};

export const fetchTrialMe = async () => {
  const res = await API.get("/trial/auth/me", { timeout: 15_000 });
  return res.data;
};

/** Trial tenant signup accounts (for User Management Total/New + shared list). */
export const fetchTrialMembers = async () => {
  const res = await API.get("/trial/auth/members", { timeout: 15_000 });
  return res.data;
};

export const resendTrialConfirmation = async ({ email, password }) => {
  const res = await API.post(
    "/trial/auth/resend-confirmation",
    { email, password },
    { timeout: 20_000 },
  );
  return res.data;
};

/** Trial feature blobs (workspace, scoring, etc.) — requires Bearer trial token */
export {
  fetchTrialFeature,
  saveTrialFeature,
  resetTrialFeature,
  loadTrialFeatureData,
  persistTrialFeatureData,
  canUseTrialFeatures,
  TRIAL_FEATURE_KEYS,
} from "./trialFeatureApi.js";

/* ================= RFP DOCUMENT ================= */
export const generateRfpDocument = async (payload) => {
  requireAccess("exportDocx");
  const res = await API.post("/generate-rfp-document", payload, {
    responseType: "blob",
  });
  return assertBlobIsDocxOrThrow(res, "Generate RFP document");
};

/* ================= DATA PRIVACY (GDPR / CCPA / DPDP) ================= */
export const exportMyTrialData = async () => {
  const res = await API.get("/trial/auth/export-my-data", { timeout: 30_000 });
  return res.data;
};

export const deleteMyTrialAccount = async () => {
  const res = await API.delete("/trial/auth/account", { timeout: 30_000 });
  return res.data;
};

export const forgotTrialPassword = async (email) => {
  const res = await API.post("/trial/auth/forgot-password", { email }, { timeout: 30_000 });
  return res.data;
};

export const resetTrialPassword = async ({ token, newPassword }) => {
  const res = await API.post(
    "/trial/auth/reset-password",
    { token, newPassword },
    { timeout: 30_000 },
  );
  return res.data;
};

export const updateTrialProfile = async ({ name }) => {
  const res = await API.patch("/trial/auth/profile", { name }, { timeout: 30_000 });
  return res.data;
};

/* ================= ERROR HANDLER ================= */
API.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.config && (error.config.accountToken !== getTrialSession()?.token || error.config.accountScope !== accountScope())) {
      return Promise.reject(Object.assign(new Error("Account access changed during request."), { code: "account_changed" }));
    }
    const status = error?.response?.status;
    const detail = error?.response?.data;
    const code = typeof detail === "object" && !(detail instanceof Blob) ? detail?.code : "";
    const reqUrl = String(error?.config?.url || "");
    if (status === 403 && getTrialSession() && !reqUrl.includes("/trial/auth/me")) {
      window.dispatchEvent(new CustomEvent("juno:access-denied", { detail: typeof detail?.error === "string" ? detail.error : undefined }));
    }
    // Clear expired/revoked trial JWT so the user isn't stuck with a dead token.
    if (
      status === 401 &&
      (reqUrl === "/trial/auth/me" || code === "session_expired" || code === "invalid_session" || code === "trial_expired" || code === "tenant_disabled") &&
      error.config?.accountToken &&
      !reqUrl.includes("/trial/auth/login")
    ) {
      endTabSession({ clearSharedAuth: true, broadcast: true });
    }
    if (detail instanceof Blob) {
      console.error("API error:", error.message, "(response body is a Blob; status", status + ")");
    } else {
      console.error("API error:", detail || error.message);
    }
    return Promise.reject(error);
  }
);

export default API;