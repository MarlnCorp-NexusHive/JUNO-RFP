import { canAccess } from "../../../services/entitlements.js";
import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { useTrialCollabT } from "../../rfp-collaboration/useTrialCollabT.js";
import GrantPursuitPlanPanel from "./GrantPursuitPlanPanel.jsx";
import {
  getFolders,
  saveFolders,
  addFolder,
  updateFolder,
  deleteFolder,
  flattenFolderTree,
  buildFolderTree,
  getDocuments,
  addDocument,
  updateDocument,
  deleteDocument,
  appendExtractedQAs,
  replaceExtractedQAsInContentHub,
  ensureBoilerplateLibrary,
  hydrateWorkspaceFromBackend,
  hydrateContentHubFromBackend,
  buildQaLibraryContextForRequirement,
  upsertWorkspaceAnswerInContentHub,
  getWorkspaceFileBytes,
} from "../services/proposalManagerStorage";
import { isTrialUserSession } from "../../rfp-collaboration/useTrialCollabT.js";
import { parseLocalStorageJson } from "../../../utils/safeStorage.js";
import { isProjectTeamName } from "../../../utils/projectTeam.js";
import { extractFromFile, extractFromText } from "../services/extractFromDocument";
import { RFP_DOCUMENT_TYPES, DOCUMENT_TYPE_TO_TAGS } from "../data/documentTypes";
import {
  FiFolder,
  FiFolderPlus,
  FiFile,
  FiUpload,
  FiTrash2,
  FiEdit2,
  FiZap,
  FiMessageSquare,
  FiRefreshCw,
  FiUserPlus,
  FiGrid,
  FiSearch,
  FiX,
  FiMail,
  FiChevronRight,
  FiChevronDown,
} from "react-icons/fi";
import { useProposalIssuer } from "./ProposalIssuerContext";
import { SAMPLE_COMPANIES } from "../data/companyIntelligenceSamples";
import { fetchCompanyIntelligence } from "../../../services/companyIntelligenceService";
import {
  generateAnswer,
  structureRfpRequirementsWithAi,
  extractStructuredRfpData,
  seedWorkspaceDocument,
  saveWorkspaceDocument,
  getWorkspaceDocument,
  exportWorkspaceDocument,
  exportWorkspaceDocumentStyled,
  emailWorkspaceDocument,
  getWorkspaceEmailStatus,
} from "../../../services/api.js";
import { rfpCollab } from "../../../services/rfpCollabApi.js";
import { ensureProposalManagerCollabSession } from "../../rfp-collaboration/rfpCollabSession.js";
import {
  buildCollabQuestionsPayload,
  mapServerQuestionsToLocalIndices,
} from "../services/workspaceCollabBridge.js";
import RichTextAnswerEditor, { toPlainTextFromHtml, toHtmlFromPlain } from "./document/RichTextAnswerEditor.jsx";

const ACCEPT = ".pdf,.doc,.docx,.txt,.xlsx,.xls";
const MAX_FILE_MB = 25;

/** Demo proposal_manager login only — trial and other roles keep a single simple export. */
function isDemoProposalManagerSession() {
  if (isTrialUserSession()) return false;
  const user = parseLocalStorageJson("rbac_current_user");
  const username = String(user?.username || "").toLowerCase();
  const role = String(user?.role || "").toLowerCase();
  const team = String(user?.team || "").toLowerCase();
  return (
    username === "proposal_manager" ||
    role === "proposal manager" ||
    isProjectTeamName(team)
  );
}

/** Remove characters invalid in Windows / macOS download file names. */
function sanitizeFileNameSegment(raw, maxLen = 100) {
  return String(raw || "")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

/**
 * Base name for workspace exports: issuer when linked (e.g. "RFP Response — Amazon"),
 * otherwise the RFP document title without extension.
 */
function workspaceResponseDownloadBase(issuerName, rfpTitle) {
  const company = sanitizeFileNameSegment(issuerName);
  if (company) return `RFP Response — ${company}`;
  const title = sanitizeFileNameSegment(String(rfpTitle || "").replace(/\.[^/.]+$/, ""));
  return title || "RFP Response";
}

const COLLAB_STATUS_KEYS = {
  unassigned: "rfpCollaboration.status.unassigned",
  assigned: "rfpCollaboration.status.assigned",
  in_progress: "rfpCollaboration.status.inProgress",
  submitted: "rfpCollaboration.status.submitted",
  approved: "rfpCollaboration.status.approved",
  rejected: "rfpCollaboration.status.rejected",
  changes_requested: "rfpCollaboration.status.changesRequested",
};

/** Mini preview for “simple Q&A” export in the download modal. */
function ExportSimpleFormatThumbnail({ className = "" }) {
  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-emerald-200/80 dark:border-emerald-800/80 bg-gradient-to-br from-white via-emerald-50/40 to-teal-50/30 dark:from-gray-900 dark:via-emerald-950/30 dark:to-gray-900 shadow-inner ${className}`}
      aria-hidden
    >
      <div className="h-2 w-full bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500" />
      <div className="p-3 space-y-2.5">
        <div className="flex items-center gap-1.5">
          <div className="h-2 w-8 rounded-sm bg-emerald-600/90 dark:bg-emerald-400/80" />
          <div className="h-2 flex-1 rounded-sm bg-gray-200 dark:bg-gray-600" />
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-1">
            <div className="flex gap-1.5 items-center">
              <span className="text-[9px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">{i + 1}.</span>
              <div className="h-1.5 flex-1 rounded-sm bg-gray-300/90 dark:bg-gray-500/80" style={{ maxWidth: `${70 - i * 8}%` }} />
            </div>
            <div className="ml-3.5 space-y-0.5 pl-1 border-l-2 border-emerald-200/70 dark:border-emerald-800/60">
              <div className="h-1 rounded-sm bg-gray-200/95 dark:bg-gray-600 w-full" />
              <div className="h-1 rounded-sm bg-gray-200/80 dark:bg-gray-600 w-[92%]" />
              <div className="h-1 rounded-sm bg-gray-100 dark:bg-gray-700 w-[55%]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Mini preview for “styled proposal” export in the download modal. */
function ExportStyledFormatThumbnail({ className = "" }) {
  return (
    <div
      className={`relative overflow-hidden rounded-[10px] border border-[#D8E0EA] bg-[#F4F6F9] dark:border-[#2A3548] dark:bg-[#0B1017] shadow-none ${className}`}
      aria-hidden
    >
      <div className="flex h-14 bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-700 px-2.5 py-2 items-center gap-2">
        <div className="h-8 w-8 rounded-lg bg-white/20 ring-1 ring-white/30 shrink-0" />
        <div className="flex-1 space-y-1 min-w-0">
          <div className="h-1.5 w-[85%] rounded-sm bg-white/90" />
          <div className="h-1 w-[45%] rounded-sm bg-white/50" />
        </div>
      </div>
      <div className="p-2.5 flex gap-2">
        <div className="w-5 shrink-0 rounded-md bg-indigo-100/80 dark:bg-indigo-900/50 flex flex-col gap-1 p-1">
          <div className="h-1 w-full rounded-sm bg-indigo-300 dark:bg-indigo-600" />
          <div className="h-1 w-full rounded-sm bg-indigo-200/70 dark:bg-indigo-700/50" />
          <div className="h-1 w-full rounded-sm bg-indigo-200/50 dark:bg-indigo-700/30" />
        </div>
        <div className="flex-1 space-y-1.5 min-w-0">
          <div className="h-2 w-[55%] rounded-sm bg-indigo-500/85 dark:bg-indigo-400/70" />
          <div className="grid grid-cols-2 gap-1">
            <div className="h-6 rounded border border-indigo-200/60 dark:border-indigo-800/50 bg-white/60 dark:bg-gray-800/60" />
            <div className="h-6 rounded border border-indigo-200/60 dark:border-indigo-800/50 bg-white/60 dark:bg-gray-800/60" />
          </div>
          <div className="h-1.5 w-full rounded-sm bg-gray-200 dark:bg-gray-600" />
          <div className="h-1.5 w-[88%] rounded-sm bg-gray-200/80 dark:bg-gray-600" />
          <div className="h-1.5 w-[72%] rounded-sm bg-gray-100 dark:bg-gray-700" />
        </div>
      </div>
    </div>
  );
}

function formatDate(iso) {
  try {
    return new Date(iso).toLocaleDateString(undefined, { dateStyle: "short" });
  } catch {
    return iso;
  }
}

function humanFactKey(key) {
  return key
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

function rfpQuestionKey(index) {
  return `q_${index}`;
}

/** Prefer stored answer; for requirement-only rows (empty answer) show full question text. */
function workspaceReferenceText(row) {
  if (!row) return "—";
  const a = (row.answer || "").trim();
  if (a) return a;
  const q = (row.question || "").trim();
  return q || "—";
}

async function messageFromApiError(error) {
  const data = error?.response?.data;
  if (data instanceof Blob) {
    try {
      const text = await data.text();
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed.error === "string") return parsed.error;
      } catch {
        /* not JSON */
      }
      return text || error.message;
    } catch {
      return error?.message ?? "Request failed";
    }
  }
  if (data && typeof data === "object" && typeof data.error === "string") return data.error;
  return error?.message ?? "Request failed";
}

export default function ProposalManagerWorkspace() {
  const t = useTrialCollabT();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isTrial = isTrialUserSession();
  const showStyledDocumentExport = isDemoProposalManagerSession();
  const { issuer, linkFromIntelligence, clearLink, disableIssuerTailoring, setDisableIssuerTailoring, effectiveIssuerName } =
    useProposalIssuer();
  const [issuerBrief, setIssuerBrief] = useState("");
  const [companyQuery, setCompanyQuery] = useState("");
  const [companyPickerOpen, setCompanyPickerOpen] = useState(false);
  const [companyLoading, setCompanyLoading] = useState(false);
  const [companyError, setCompanyError] = useState("");
  const [grantPursuitKey, setGrantPursuitKey] = useState(() =>
    String(searchParams.get("grantPursuit") || "").trim(),
  );
  useEffect(() => {
    if (issuer?.narrative) setIssuerBrief(issuer.narrative);
  }, [issuer?.linkedAt, issuer?.narrative]);

  const companySuggestions = useMemo(() => {
    const q = companyQuery.trim().toLowerCase();
    if (!q) return [];
    return SAMPLE_COMPANIES
      .filter((c) => c.name.toLowerCase().includes(q) || c.ticker.toLowerCase().includes(q))
      .slice(0, 8);
  }, [companyQuery]);

  const selectWorkspaceCompany = useCallback(async (rawQuery) => {
    const q = String(rawQuery || companyQuery || "").trim();
    if (!q) {
      setCompanyError(t("proposalManagerWorkspace.companySelectRequired", { defaultValue: "Enter a company name or ticker." }));
      return;
    }
    setCompanyError("");
    setCompanyLoading(true);
    try {
      const data = await fetchCompanyIntelligence({
        companyName: q,
        ticker: q.length <= 6 && /^[A-Z0-9.-]+$/i.test(q) ? q : undefined,
      });
      if (!data || data.error || !data.financials) {
        setCompanyError(
          data?.error
            || t("proposalManagerWorkspace.companySelectFailed", { defaultValue: "Could not load that company. Try another name or ticker." }),
        );
        return;
      }
      const ok = linkFromIntelligence(data);
      if (!ok) {
        setCompanyError(t("proposalManagerWorkspace.companySelectFailed", { defaultValue: "Could not link that company to this workspace." }));
        return;
      }
      setCompanyQuery("");
      setCompanyPickerOpen(false);
    } catch (e) {
      setCompanyError(e?.message || t("proposalManagerWorkspace.companySelectFailed", { defaultValue: "Could not load that company. Try another name or ticker." }));
    } finally {
      setCompanyLoading(false);
    }
  }, [companyQuery, linkFromIntelligence, t]);

  const clearWorkspaceCompany = useCallback(() => {
    clearLink();
    setIssuerBrief("");
    setCompanyQuery("");
    setCompanyError("");
    setCompanyPickerOpen(true);
  }, [clearLink]);

  const [folders, setFolders] = useState(() => {
    ensureBoilerplateLibrary();
    return getFolders();
  });
  const [documents, setDocuments] = useState(getDocuments);

  useEffect(() => {
    if (!isTrialUserSession()) return undefined;
    let cancelled = false;
    (async () => {
      await hydrateWorkspaceFromBackend();
      if (cancelled) return;
      setFolders(getFolders());
      setDocuments(getDocuments());
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const [selectedFolderId, setSelectedFolderId] = useState(null);
  const [expandedFolderIds, setExpandedFolderIds] = useState(() => new Set());
  const [documentTypeId, setDocumentTypeId] = useState(() =>
    searchParams.get("grantPursuit") ? "grants" : "solicitation",
  );
  const folderRows = useMemo(
    () => flattenFolderTree(buildFolderTree(folders)),
    [folders],
  );
  const visibleFolderRows = useMemo(() => {
    return folderRows.filter((row) => {
      if (!row.parentId) return true;
      // Show if every ancestor is expanded
      let pid = row.parentId;
      const byId = new Map(folderRows.map((r) => [r.id, r]));
      while (pid) {
        if (!expandedFolderIds.has(pid)) return false;
        pid = byId.get(pid)?.parentId || null;
      }
      return true;
    });
  }, [folderRows, expandedFolderIds]);
  useEffect(() => {
    const key = String(searchParams.get("grantPursuit") || "").trim();
    if (key) {
      setGrantPursuitKey(key);
      setDocumentTypeId("grants");
    }
  }, [searchParams]);

  const handleSelectGrantPursuit = useCallback(
    (key) => {
      const next = String(key || "").trim();
      setGrantPursuitKey(next);
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (next) {
            p.set("grantPursuit", next);
          } else {
            p.delete("grantPursuit");
          }
          return p;
        },
        { replace: true },
      );
      if (next) setDocumentTypeId("grants");
    },
    [setSearchParams],
  );
  const [uploading, setUploading] = useState(false);
  const [scanProgress, setScanProgress] = useState(null);
  const [scanningId, setScanningId] = useState(null);
  const [editingFolderId, setEditingFolderId] = useState(null);
  const [newFolderName, setNewFolderName] = useState("");
  const fileInputRef = useRef(null);
  const rfpBackfillDone = useRef(new Set());
  const qaLibrarySyncTimerRef = useRef(null);
  const [rfpId, setRfpId] = useState(null);
  useEffect(() => {
    const docId = String(searchParams.get("doc") || "").trim();
    if (!docId) return;
    const exists = getDocuments().some((d) => d.id === docId);
    if (!exists) return;
    setRfpId(docId);
    setDocumentTypeId((prev) => (prev === "grants" ? prev : "solicitation"));
  }, [searchParams]);
  const [answers, setAnswers] = useState({});
  const [selectedQuestionIndex, setSelectedQuestionIndex] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiSplitLoading, setAiSplitLoading] = useState(false);
  const [aiSplitError, setAiSplitError] = useState("");

  const [showAuditModal, setShowAuditModal] = useState(false);
  const [auditAuditors, setAuditAuditors] = useState([]);
  const [selectedAuditorId, setSelectedAuditorId] = useState("");
  const [auditAssignBusy, setAuditAssignBusy] = useState(false);
  const [auditAssignError, setAuditAssignError] = useState("");
  const [collabQuestionByIndex, setCollabQuestionByIndex] = useState({});
  const [collabStaleNotice, setCollabStaleNotice] = useState("");
  const [structuredExtractLoading, setStructuredExtractLoading] = useState(false);
  const [structuredExtractError, setStructuredExtractError] = useState("");
  const [structuredExtractResult, setStructuredExtractResult] = useState(null);
  const [showStructuredModal, setShowStructuredModal] = useState(false);
  const [workspaceDocumentModel, setWorkspaceDocumentModel] = useState({
    title: "RFP Response",
    sections: [],
  });
  const [workspaceDocumentSyncError, setWorkspaceDocumentSyncError] = useState("");
  const [workspaceDocExporting, setWorkspaceDocExporting] = useState(false);
  const [styledDocExporting, setStyledDocExporting] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailKind, setEmailKind] = useState("original"); // original | simple | styled
  const [emailTo, setEmailTo] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailMessage, setEmailMessage] = useState("");
  const [emailSending, setEmailSending] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [emailSuccess, setEmailSuccess] = useState("");
  const [emailConfigured, setEmailConfigured] = useState(null);

  const refreshDocs = useCallback(() => setDocuments(getDocuments()));
  const refreshFolders = useCallback(() => setFolders(getFolders()));

  const handleAddFolder = (asSubfolder = Boolean(selectedFolderId)) => {
    const name = newFolderName.trim() || t("proposalManagerWorkspace.newFolderDefault");
    const parentId = asSubfolder ? selectedFolderId : null;
    const id = addFolder(name, parentId);
    setNewFolderName("");
    refreshFolders();
    if (id) setSelectedFolderId(id);
  };

  const handleRenameFolder = (id) => {
    const name = newFolderName.trim();
    if (name) {
      updateFolder(id, name);
      setEditingFolderId(null);
      setNewFolderName("");
      refreshFolders();
    }
  };

  const handleDeleteFolder = (id) => {
    deleteFolder(id);
    refreshDocs();
    refreshFolders();
    const stillThere = getFolders().some((f) => f.id === selectedFolderId);
    if (!stillThere) setSelectedFolderId(null);
  };

  const handleFileSelect = async (e) => {
    const files = e.target.files;
    if (!files?.length) return;
    setUploading(true);
    for (const file of Array.from(files)) {
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      const isPdf = file.type?.includes("pdf") || ext === "pdf";
      const isTxt = file.type?.includes("text") || ext === "txt";
      const isDocx = file.type?.includes("word") || ext === "docx" || ext === "doc";
      const isXlsx = file.type?.includes("sheet") || file.type?.includes("excel") || ext === "xlsx" || ext === "xls";
      const supported = isPdf || isTxt || isDocx || isXlsx;
      if (!supported) continue;
      if (file.size > MAX_FILE_MB * 1024 * 1024) continue;

      const uploadedAt = new Date().toISOString();
      let fileDataUrl = "";
      try {
        fileDataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.onerror = () => reject(reader.error || new Error("read failed"));
          reader.readAsDataURL(file);
        });
      } catch {
        fileDataUrl = "";
      }
      const docId = addDocument({
        folderId: selectedFolderId,
        name: file.name,
        fileType: file.type || "application/pdf",
        documentTypeId,
        uploadedAt,
        extractedFacts: [],
        extractedQAs: [],
        rawText: "",
        fileDataUrl,
        fileByteLength: file.size || 0,
      });
      refreshDocs();

      try {
        const isPdf = file.type?.includes("pdf") || (file.name || "").toLowerCase().endsWith(".pdf");
        const onProgress = isPdf
          ? (p) => setScanProgress({ ...p, fileName: file.name })
          : null;
        const { text, facts, qas } = await extractFromFile(file, onProgress);
        setScanProgress(null);
        updateDocument(docId, {
          extractedFacts: facts,
          extractedQAs: qas,
          rawText: text.slice(0, 50000),
        });
        appendExtractedQAs(qas, documentTypeId, docId, DOCUMENT_TYPE_TO_TAGS);
        refreshDocs();
        if (qas.length > 0 || text.trim().length >= 80) setRfpId(docId);
      } catch (err) {
        setScanProgress(null);
        console.warn("Extract failed for", file.name, err);
      }
    }
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleRescan = async (doc) => {
    setScanningId(doc.id);
    try {
      if (doc.rawText) {
        const { facts, qas } = extractFromText(doc.rawText);
        updateDocument(doc.id, { extractedFacts: facts, extractedQAs: qas });
        appendExtractedQAs(qas, doc.documentTypeId, doc.id, DOCUMENT_TYPE_TO_TAGS);
        refreshDocs();
      }
    } catch (err) {
      console.warn("Rescan failed", err);
    }
    setScanningId(null);
  };

  const currentDocs =
    selectedFolderId === null
      ? documents
      : documents.filter((d) => d.folderId === selectedFolderId);

  const docsForWorkspace = useMemo(
    () =>
      currentDocs.filter(
        (d) => (d.extractedQAs?.length ?? 0) > 0 || (d.rawText?.length ?? 0) >= 80,
      ),
    [currentDocs],
  );

  const activeRfpDoc = useMemo(
    () => (rfpId ? documents.find((d) => d.id === rfpId) : null),
    [documents, rfpId],
  );

  const questions = useMemo(() => {
    const doc = activeRfpDoc;
    if (!doc) return [];
    const stored = doc.extractedQAs ?? [];
    if (stored.length > 0) return stored;
    const raw = doc.rawText || "";
    if (raw.length < 80) return [];
    try {
      return extractFromText(raw).qas;
    } catch {
      return [];
    }
  }, [activeRfpDoc]);

  useEffect(() => {
    if (!rfpId) return;
    const d = getDocuments().find((x) => x.id === rfpId);
    if (!d || (d.extractedQAs?.length ?? 0) > 0) return;
    const raw = d.rawText || "";
    if (raw.length < 80) return;
    if (rfpBackfillDone.current.has(rfpId)) return;
    rfpBackfillDone.current.add(rfpId);
    try {
      const { facts, qas } = extractFromText(raw);
      if (qas.length > 0) {
        updateDocument(rfpId, { extractedFacts: facts, extractedQAs: qas });
        refreshDocs();
      }
    } catch {
      /* ignore */
    }
  }, [rfpId, refreshDocs]);

  useEffect(() => {
    if (rfpId && !currentDocs.some((d) => d.id === rfpId)) {
      setRfpId(null);
      setSelectedQuestionIndex(null);
      setAnswers({});
      setAiError("");
      setAiSplitError("");
    }
  }, [currentDocs, rfpId]);

  useEffect(() => {
    if (!collabStaleNotice) return;
    const tmr = setTimeout(() => setCollabStaleNotice(""), 14_000);
    return () => clearTimeout(tmr);
  }, [collabStaleNotice]);

  useEffect(() => {
    setCollabStaleNotice("");
  }, [rfpId]);

  useEffect(() => {
    if (!rfpId) {
      setAnswers({});
      setSelectedQuestionIndex(null);
      setAiError("");
      setAiSplitError("");
      setStructuredExtractError("");
      setStructuredExtractResult(null);
      setShowStructuredModal(false);
      return;
    }
    const d = getDocuments().find((x) => x.id === rfpId);
    setAnswers(d?.rfpWorkspaceAnswers && typeof d.rfpWorkspaceAnswers === "object" ? { ...d.rfpWorkspaceAnswers } : {});
    setSelectedQuestionIndex(null);
    setAiError("");
    setAiSplitError("");
    setStructuredExtractError("");
    setStructuredExtractResult(null);
    setShowStructuredModal(false);
  }, [rfpId]);

  const collabLinkKey = useMemo(() => {
    const d = activeRfpDoc;
    if (!d?.rfpCollabWorkspaceId) return "";
    const ids = d.rfpCollabQuestionIds;
    return `${d.rfpCollabWorkspaceId}:${Array.isArray(ids) ? ids.join(",") : ""}`;
  }, [activeRfpDoc]);

  const collabLinked =
    Boolean(activeRfpDoc?.rfpCollabWorkspaceId) &&
    Array.isArray(activeRfpDoc?.rfpCollabQuestionIds) &&
    activeRfpDoc.rfpCollabQuestionIds.length === questions.length &&
    questions.length > 0;

  const collabLinkStale =
    Boolean(activeRfpDoc?.rfpCollabWorkspaceId) &&
    questions.length > 0 &&
    (!Array.isArray(activeRfpDoc?.rfpCollabQuestionIds) ||
      activeRfpDoc.rfpCollabQuestionIds.length !== questions.length);

  useEffect(() => {
    if (!rfpId || !collabLinked) {
      setCollabQuestionByIndex({});
      return;
    }
    let cancelled = false;
    let iv;
    const tick = async () => {
      if (cancelled) return;
      const doc = getDocuments().find((d) => d.id === rfpId);
      if (!doc?.rfpCollabWorkspaceId || !Array.isArray(doc.rfpCollabQuestionIds)) return;
      if (doc.rfpCollabQuestionIds.length !== questions.length) return;
      try {
        const sess = await ensureProposalManagerCollabSession();
        const tok = sess?.token;
        if (!tok) return;
        const { data } = await rfpCollab.getWorkspace(tok, doc.rfpCollabWorkspaceId);
        if (cancelled) return;
        const sqs = data.questions || [];
        const next = {};
        doc.rfpCollabQuestionIds.forEach((id, idx) => {
          if (!id) return;
          const sq = sqs.find((q) => q.id === id);
          if (sq) next[idx] = sq;
        });
        setCollabQuestionByIndex(next);
      } catch (e) {
        if (cancelled) return;
        setCollabQuestionByIndex({});
        const status = e?.response?.status;
        const msg = e?.response?.data?.error || e?.message || "";
        const notFound = status === 404 || String(msg).includes("Workspace not found");
        if (notFound) {
          const latest = getDocuments().find((d) => d.id === rfpId);
          if (latest?.rfpCollabWorkspaceId) {
            updateDocument(rfpId, { rfpCollabWorkspaceId: null, rfpCollabQuestionIds: null });
            refreshDocs();
          }
          setCollabStaleNotice(t("proposalManagerWorkspace.rfpWorkspace.collabStaleLinkCleared"));
        }
      }
    };
    tick();
    iv = setInterval(tick, 12_000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [rfpId, collabLinked, collabLinkKey, questions.length, activeRfpDoc?.rfpCollabWorkspaceId]);

  useEffect(() => {
    if (!showAuditModal) return;
    let cancelled = false;
    setAuditAssignError("");
    (async () => {
      try {
        const sess = await ensureProposalManagerCollabSession();
        const tok = sess?.token;
        if (!tok) {
          if (!cancelled) {
            setAuditAssignError(t("proposalManagerWorkspace.rfpWorkspace.auditCollabRequired"));
          }
          return;
        }
        const { data } = await rfpCollab.listAuditors(tok);
        const list = data.auditors || [];
        if (cancelled) return;
        setAuditAuditors(list);
        setSelectedAuditorId((prev) => {
          if (prev && list.some((a) => a.id === prev)) return prev;
          return list[0]?.id || "";
        });
      } catch (e) {
        if (!cancelled) setAuditAssignError(await messageFromApiError(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showAuditModal, t]);

  const handleUnlinkCollab = useCallback(() => {
    if (!rfpId) return;
    updateDocument(rfpId, { rfpCollabWorkspaceId: null, rfpCollabQuestionIds: null });
    refreshDocs();
    setCollabQuestionByIndex({});
  }, [rfpId, refreshDocs]);

  const handleConfirmAssignAudit = useCallback(async () => {
    if (rfpId == null || selectedQuestionIndex == null || selectedQuestionIndex < 0 || !selectedAuditorId) return;
    setAuditAssignBusy(true);
    setAuditAssignError("");
    try {
      const sess = await ensureProposalManagerCollabSession();
      const tok = sess?.token;
      if (!tok) {
        setAuditAssignError(t("proposalManagerWorkspace.rfpWorkspace.auditCollabRequired"));
        return;
      }
      let doc = getDocuments().find((d) => d.id === rfpId);
      if (!doc) return;
      let wsId = doc.rfpCollabWorkspaceId;
      let qIds = doc.rfpCollabQuestionIds;
      let needsNew =
        !wsId ||
        !Array.isArray(qIds) ||
        qIds.length !== questions.length ||
        !qIds[selectedQuestionIndex];

      if (!needsNew && wsId) {
        try {
          await rfpCollab.getWorkspace(tok, wsId);
        } catch (e) {
          const status = e?.response?.status;
          const msg = e?.response?.data?.error || e?.message || "";
          if (status === 404 || String(msg).includes("Workspace not found")) {
            updateDocument(rfpId, { rfpCollabWorkspaceId: null, rfpCollabQuestionIds: null });
            refreshDocs();
            doc = getDocuments().find((d) => d.id === rfpId) || doc;
            wsId = null;
            qIds = null;
            needsNew = true;
          } else {
            throw e;
          }
        }
      }

      if (needsNew) {
        const title = `${doc.name || "RFP"} — audit`;
        const { data } = await rfpCollab.createWorkspace(tok, {
          title: title.slice(0, 500),
          document: (doc.rawText || "").slice(0, 500_000),
          questions: buildCollabQuestionsPayload(questions),
        });
        wsId = data.workspace.id;
        qIds = mapServerQuestionsToLocalIndices(questions, data.questions || []);
        if (!qIds.length || qIds.some((id) => !id)) {
          setAuditAssignError(t("proposalManagerWorkspace.rfpWorkspace.auditCollabMapFailed"));
          return;
        }
        updateDocument(rfpId, { rfpCollabWorkspaceId: wsId, rfpCollabQuestionIds: qIds });
        refreshDocs();
        doc = getDocuments().find((d) => d.id === rfpId) || doc;
      }

      const questionId = (qIds || doc.rfpCollabQuestionIds || [])[selectedQuestionIndex];
      if (!questionId) {
        setAuditAssignError(t("proposalManagerWorkspace.rfpWorkspace.auditCollabMapFailed"));
        return;
      }

      await rfpCollab.assignQuestion(tok, {
        workspaceId: wsId,
        questionId,
        auditorUserId: selectedAuditorId,
      });
      setShowAuditModal(false);
      const { data: wsData } = await rfpCollab.getWorkspace(tok, wsId);
      const ids = (getDocuments().find((d) => d.id === rfpId) || doc).rfpCollabQuestionIds || qIds;
      const next = {};
      const sqs = wsData.questions || [];
      ids.forEach((id, idx) => {
        if (!id) return;
        const sq = sqs.find((q) => q.id === id);
        if (sq) next[idx] = sq;
      });
      setCollabQuestionByIndex(next);
    } catch (e) {
      setAuditAssignError(await messageFromApiError(e));
    } finally {
      setAuditAssignBusy(false);
    }
  }, [
    rfpId,
    selectedQuestionIndex,
    selectedAuditorId,
    questions,
    t,
    refreshDocs,
  ]);

  const handleAiSplitAndNumberRequirements = useCallback(async () => {
    const doc = getDocuments().find((d) => d.id === rfpId);
    const raw = doc?.rawText?.trim() || "";
    if (!rfpId || !doc || raw.length < 80) return;
    setAiSplitError("");
    setAiSplitLoading(true);
    try {
      const { items } = await structureRfpRequirementsWithAi(raw);
      if (!Array.isArray(items) || items.length === 0) {
        setAiSplitError(t("proposalManagerWorkspace.rfpWorkspace.aiSplitEmpty"));
        return;
      }
      const qas = items.map((it, i) => {
        const n = typeof it.n === "number" && it.n >= 1 ? it.n : i + 1;
        const q = (it.q || "").trim();
        // Keep model/source wording as-is; only add a workspace number if none is present.
        const question = /^\d+[\.)]\s/.test(q) ? q : `${n}. ${q}`;
        return { question, answer: "" };
      });
      updateDocument(rfpId, {
        extractedQAs: qas,
        rfpWorkspaceAnswers: {},
        rfpCollabWorkspaceId: null,
        rfpCollabQuestionIds: null,
      });
      replaceExtractedQAsInContentHub(rfpId, qas, doc.documentTypeId, DOCUMENT_TYPE_TO_TAGS);
      rfpBackfillDone.current.add(rfpId);
      refreshDocs();
      setAnswers({});
      setSelectedQuestionIndex(null);
      setAiError("");
    } catch (e) {
      setAiSplitError(
        e?.response?.data?.error ?? e?.message ?? t("proposalManagerWorkspace.rfpWorkspace.aiSplitFailed"),
      );
    } finally {
      setAiSplitLoading(false);
    }
  }, [rfpId, t, refreshDocs]);

  const handleExtractStructured = useCallback(async () => {
    const doc = getDocuments().find((d) => d.id === rfpId);
    const raw = doc?.rawText?.trim() || "";
    if (!rfpId || !doc || raw.length < 80) return;
    setStructuredExtractError("");
    setStructuredExtractLoading(true);
    try {
      const opts = { documentId: doc.id };
      if (doc.rfpCollabWorkspaceId) opts.workspaceId = doc.rfpCollabWorkspaceId;
      const data = await extractStructuredRfpData(raw, opts);
      setStructuredExtractResult(data);
      setShowStructuredModal(true);
    } catch (e) {
      setStructuredExtractError(await messageFromApiError(e));
    } finally {
      setStructuredExtractLoading(false);
    }
  }, [rfpId]);

  const totalQuestions = questions.length;
  const answeredCount = useMemo(() => {
    if (!totalQuestions) return 0;
    let n = 0;
    for (let i = 0; i < totalQuestions; i++) {
      const v = answers[rfpQuestionKey(i)];
      if (typeof v === "string" && v.trim().length > 0) n += 1;
    }
    return n;
  }, [answers, totalQuestions]);

  const progressPercent = totalQuestions ? Math.round((answeredCount / totalQuestions) * 100) : 0;

  const persistAnswers = useCallback(
    (docId, nextAnswers) => {
      updateDocument(docId, { rfpWorkspaceAnswers: nextAnswers });
      refreshDocs();
    },
    [refreshDocs],
  );

  const syncAnswerToQaLibrary = useCallback(
    (questionText, answerText, responseKey, { immediate = false } = {}) => {
      const q = String(questionText || "").trim();
      const a = String(answerText || "").trim();
      if (!rfpId || !q || a.length < 12) return;

      const run = () => {
        upsertWorkspaceAnswerInContentHub({
          question: q,
          answer: a,
          sourceDocumentId: rfpId,
          workspaceResponseKey: responseKey || null,
          tags: ["RFP Response", "Workspace"],
        });
      };

      if (immediate) {
        if (qaLibrarySyncTimerRef.current) {
          clearTimeout(qaLibrarySyncTimerRef.current);
          qaLibrarySyncTimerRef.current = null;
        }
        run();
        return;
      }

      if (qaLibrarySyncTimerRef.current) clearTimeout(qaLibrarySyncTimerRef.current);
      qaLibrarySyncTimerRef.current = setTimeout(run, 900);
    },
    [rfpId],
  );

  useEffect(() => {
    return () => {
      if (qaLibrarySyncTimerRef.current) clearTimeout(qaLibrarySyncTimerRef.current);
    };
  }, []);

  const handleAnswerChange = useCallback(
    (key, value) => {
      if (!rfpId) return;
      setAnswers((prev) => {
        const next = { ...prev, [key]: value };
        persistAnswers(rfpId, next);
        return next;
      });
      const idxMatch = String(key || "").match(/(\d+)$/);
      const idx = idxMatch ? Number(idxMatch[1]) : NaN;
      const questionText =
        Number.isInteger(idx) && idx >= 0 ? questions[idx]?.question : "";
      if (questionText) {
        syncAnswerToQaLibrary(questionText, value, key, { immediate: false });
      }
    },
    [rfpId, persistAnswers, questions, syncAnswerToQaLibrary],
  );

  const handleInsertAuditorResponse = useCallback(() => {
    if (selectedQuestionIndex == null || selectedQuestionIndex < 0) return;
    const key = rfpQuestionKey(selectedQuestionIndex);
    const cq = collabQuestionByIndex[selectedQuestionIndex];
    const text = (cq?.submittedAnswer || "").trim();
    if (!text) return;
    const cur = (answers[key] || "").trim();
    const merged = cur ? `${cur}\n\n---\n${text}` : text;
    handleAnswerChange(key, merged);
  }, [selectedQuestionIndex, collabQuestionByIndex, answers, handleAnswerChange]);

  useEffect(() => {
    if (!rfpId || !collabLinked) return;
    setAnswers((prev) => {
      const next = { ...prev };
      let changed = false;
      const synced = [];

      Object.entries(collabQuestionByIndex).forEach(([idxStr, cq]) => {
        const idx = Number(idxStr);
        if (!Number.isInteger(idx) || idx < 0) return;
        if (cq?.status !== "approved") return;

        const approvedText = String(cq?.submittedAnswer || "").trim();
        if (!approvedText) return;

        const key = rfpQuestionKey(idx);
        const existing = String(next[key] || "").trim();
        if (existing) return;

        next[key] = approvedText;
        changed = true;
        const qText = questions[idx]?.question;
        if (qText) synced.push({ qText, approvedText, key });
      });

      if (!changed) return prev;
      persistAnswers(rfpId, next);
      synced.forEach(({ qText, approvedText, key }) => {
        upsertWorkspaceAnswerInContentHub({
          question: qText,
          answer: approvedText,
          sourceDocumentId: rfpId,
          workspaceResponseKey: key,
          tags: ["RFP Response", "Workspace", "Auditor Approved"],
        });
      });
      return next;
    });
  }, [rfpId, collabLinked, collabQuestionByIndex, persistAnswers, questions]);

  const handleGenerateAiAnswer = useCallback(async () => {
    if (rfpId == null || selectedQuestionIndex == null || selectedQuestionIndex < 0) return;
    const row = questions[selectedQuestionIndex];
    if (!row?.question?.trim()) return;
    setAiError("");
    setAiLoading(true);
    const key = rfpQuestionKey(selectedQuestionIndex);
    const draftAnswer = (answers[key] || "").trim();
    const context = disableIssuerTailoring ? "" : (issuerBrief || "").trim().slice(0, 4000);
    const qLine = row.question.trim();
    const docNum = qLine.match(/^(\d+)[\.)]\s/);
    const numberingNote = docNum
      ? `This requirement is numbered ${docNum[1]} in the solicitation text. Respond to this numbered item only.`
      : `This is workspace item ${selectedQuestionIndex + 1} of ${questions.length}. Treat it as one discrete requirement.`;
    const promptParts = [
      "You are a professional proposal writer. Draft a concise, formal response suitable for an RFP submission.",
      "",
      numberingNote,
      "",
      "Requirement / question from the RFP:",
      qLine,
    ];
    if (context) {
      promptParts.push("", "Optional context (issuer / capture notes — use only if relevant):", context);
    }
    if (draftAnswer) {
      promptParts.push(
        "",
        "The offeror has typed a short draft in the response box. Turn it into a full, submission-ready answer.",
        "Rules:",
        "- Preserve the meaning and any facts in the draft (yes/no, counts, numbers such as \"5\", refusals such as \"No\", etc.); do not contradict the draft.",
        "- If the draft is very brief, interpret it in the context of the requirement above and expand with clear, professional prose appropriate for an RFP.",
        "- Do not paste the draft alone; expand it into complete sentences and paragraphs as needed.",
        "",
        "Draft to expand:",
        draftAnswer,
      );
    }
    promptParts.push("", "Respond in clear prose. Do not repeat the question as a heading unless necessary.");
    try {
      if (isTrialUserSession()) {
        await hydrateContentHubFromBackend().catch(() => {});
      }
      const libraryContext = buildQaLibraryContextForRequirement(qLine, { limit: 14 });
      const text = await generateAnswer(promptParts.join("\n"), { libraryContext });
      handleAnswerChange(key, text);
      syncAnswerToQaLibrary(qLine, text, key, { immediate: true });
      setWorkspaceDocumentModel((prev) => ({
        ...prev,
        sections: (prev.sections || []).map((s) =>
          s.id === key ? { ...s, answerHtml: toHtmlFromPlain(text) } : s,
        ),
      }));
    } catch (e) {
      setAiError(e?.response?.data?.error ?? e?.message ?? "AI request failed");
    } finally {
      setAiLoading(false);
    }
  }, [rfpId, selectedQuestionIndex, questions, answers, issuerBrief, disableIssuerTailoring, handleAnswerChange, syncAnswerToQaLibrary]);

  const selectedKey =
    selectedQuestionIndex != null && selectedQuestionIndex >= 0
      ? rfpQuestionKey(selectedQuestionIndex)
      : null;

  const workspaceDocId = useMemo(() => {
    if (!rfpId) return null;
    const raw = String(activeRfpDoc?.rfpCollabWorkspaceId || "").trim();
    if (!raw) return `pm_${rfpId}`;
    const collabKey = raw.replace(/^collab_/i, "");
    return `collab_${collabKey}`;
  }, [rfpId, activeRfpDoc?.rfpCollabWorkspaceId]);

  const computedDocumentModel = useMemo(() => {
    const sections = questions.map((row, idx) => {
      const key = rfpQuestionKey(idx);
      const plain = answers[key] ?? "";
      const existing = workspaceDocumentModel.sections?.find((s) => s.id === key);
      const answerHtml = existing?.answerHtml?.trim() ? existing.answerHtml : toHtmlFromPlain(plain);
      return {
        id: key,
        question: (row?.question || "").trim(),
        answerHtml,
        formatting: existing?.formatting || {},
      };
    });
    return {
      title: workspaceDocumentModel.title || "RFP Response",
      sections,
    };
  }, [questions, answers, workspaceDocumentModel]);

  useEffect(() => {
    if (!workspaceDocId) return;
    let cancelled = false;
    (async () => {
      try {
        setWorkspaceDocumentSyncError("");
        const loaded = await getWorkspaceDocument(workspaceDocId);
        if (!cancelled && loaded?.document) {
          setWorkspaceDocumentModel(loaded.document);
          return;
        }
      } catch {
        // not found is expected on first load
      }
      try {
        const seeded = await seedWorkspaceDocument(workspaceDocId, { questions, answers });
        if (!cancelled && seeded?.document) {
          setWorkspaceDocumentModel(seeded.document);
        }
      } catch (e) {
        if (!cancelled) setWorkspaceDocumentSyncError(e?.message || "Could not initialize document model");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceDocId]);

  useEffect(() => {
    if (!workspaceDocId) return;
    const timer = setTimeout(async () => {
      try {
        setWorkspaceDocumentSyncError("");
        await saveWorkspaceDocument(workspaceDocId, computedDocumentModel);
      } catch (e) {
        setWorkspaceDocumentSyncError(e?.message || "Could not sync document model");
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [workspaceDocId, computedDocumentModel]);

  const handleDownloadWorkspaceDocument = useCallback(async () => {
    if (!workspaceDocId) return;
    setWorkspaceDocExporting(true);
    try {
      await saveWorkspaceDocument(workspaceDocId, computedDocumentModel);
      const blob = await exportWorkspaceDocument(workspaceDocId);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const base = workspaceResponseDownloadBase(effectiveIssuerName || activeRfpDoc?.name, activeRfpDoc?.name);
      a.download = `${base} (Q&A).docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setShowExportModal(false);
    } catch (e) {
      setWorkspaceDocumentSyncError(await messageFromApiError(e));
    } finally {
      setWorkspaceDocExporting(false);
    }
  }, [workspaceDocId, computedDocumentModel, activeRfpDoc?.name, effectiveIssuerName]);

  const handleDownloadStyledWorkspaceDocument = useCallback(async () => {
    if (!workspaceDocId) return;
    setStyledDocExporting(true);
    setWorkspaceDocumentSyncError("");
    try {
      await saveWorkspaceDocument(workspaceDocId, computedDocumentModel);
      const verify = await getWorkspaceDocument(workspaceDocId);
      if (!verify?.document) {
        await seedWorkspaceDocument(workspaceDocId, { questions, answers });
        await saveWorkspaceDocument(workspaceDocId, computedDocumentModel);
      }
      const blob = await exportWorkspaceDocumentStyled(workspaceDocId, effectiveIssuerName || undefined);
      const base = workspaceResponseDownloadBase(effectiveIssuerName || activeRfpDoc?.name, activeRfpDoc?.name);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${base} (Marln proposal).docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setShowExportModal(false);
    } catch (e) {
      setWorkspaceDocumentSyncError(await messageFromApiError(e));
    } finally {
      setStyledDocExporting(false);
    }
  }, [
    workspaceDocId,
    computedDocumentModel,
    activeRfpDoc?.name,
    questions,
    answers,
    effectiveIssuerName,
  ]);

  const originalFileForEmail = useMemo(() => {
    if (!rfpId) return null;
    return getWorkspaceFileBytes(rfpId);
  }, [rfpId, documents]);

  const openEmailModal = useCallback(async () => {
    setEmailError("");
    setEmailSuccess("");
    setEmailSubject("");
    setEmailMessage("");
    const hasOriginal = Boolean(getWorkspaceFileBytes(rfpId)?.dataUrl);
    setEmailKind(hasOriginal ? "original" : workspaceDocId ? "simple" : "original");
    setShowEmailModal(true);
    try {
      const status = await getWorkspaceEmailStatus();
      setEmailConfigured(Boolean(status?.configured));
    } catch {
      setEmailConfigured(false);
    }
  }, [rfpId, workspaceDocId]);

  const handleSendWorkspaceEmail = useCallback(async () => {
    setEmailError("");
    setEmailSuccess("");
    const to = emailTo.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      setEmailError(
        t("proposalManagerWorkspace.rfpWorkspace.emailInvalidTo", {
          defaultValue: "Enter a valid recipient email address.",
        }),
      );
      return;
    }

    setEmailSending(true);
    try {
      const user = parseLocalStorageJson("rbac_current_user");
      const senderName =
        String(user?.name || user?.username || "").trim() || "JUNO RFP teammate";

      let payload = {
        to,
        subject: emailSubject.trim() || undefined,
        message: emailMessage.trim() || undefined,
        senderName,
        kind: emailKind,
      };

      if (emailKind === "original") {
        const file = getWorkspaceFileBytes(rfpId);
        if (!file?.dataUrl) {
          setEmailError(
            t("proposalManagerWorkspace.rfpWorkspace.emailMissingOriginal", {
              defaultValue:
                "Original file is not available. Re-upload the RFP/grant in this browser session, then try again.",
            }),
          );
          return;
        }
        payload = {
          ...payload,
          filename: file.name || activeRfpDoc?.name || "document",
          contentBase64: file.dataUrl,
          contentType: file.fileType || activeRfpDoc?.fileType || "application/octet-stream",
        };
      } else {
        if (!workspaceDocId) {
          setEmailError(
            t("proposalManagerWorkspace.rfpWorkspace.emailMissingWorkspace", {
              defaultValue: "Link or open a response workspace before emailing an export.",
            }),
          );
          return;
        }
        if (emailKind === "styled" && answeredCount === 0) {
          setEmailError(
            t("proposalManagerWorkspace.rfpWorkspace.emailStyledNeedsAnswers", {
              defaultValue: "Add at least one answer before emailing the styled proposal.",
            }),
          );
          return;
        }
        await saveWorkspaceDocument(workspaceDocId, computedDocumentModel);
        payload = {
          ...payload,
          workspaceId: workspaceDocId,
          issuerName: effectiveIssuerName || undefined,
        };
      }

      const result = await emailWorkspaceDocument(payload);
      setEmailSuccess(
        t("proposalManagerWorkspace.rfpWorkspace.emailSent", {
          defaultValue: "Email sent to {{to}}.",
          to: result?.to || to,
        }),
      );
    } catch (e) {
      const code = e?.response?.data?.code;
      const msg = e?.response?.data?.error || e?.message;
      if (code === "email_not_configured") {
        setEmailError(
          t("proposalManagerWorkspace.rfpWorkspace.emailNotConfigured", {
            defaultValue:
              "Email is not configured on the server. Set RESEND_API_KEY (and RESEND_FROM) on the backend.",
          }),
        );
      } else {
        setEmailError(
          msg ||
            t("proposalManagerWorkspace.rfpWorkspace.emailFailed", {
              defaultValue: "Could not send email. Try again.",
            }),
        );
      }
    } finally {
      setEmailSending(false);
    }
  }, [
    emailTo,
    emailSubject,
    emailMessage,
    emailKind,
    rfpId,
    activeRfpDoc?.name,
    activeRfpDoc?.fileType,
    workspaceDocId,
    computedDocumentModel,
    effectiveIssuerName,
    answeredCount,
    t,
  ]);

  return (
    <div className="min-h-screen bg-[#F4F6F9] dark:bg-gray-900 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div
          data-tour="1"
          data-tour-title-en="Response workspace"
          data-tour-title-ar="مساحة الاستجابة"
          data-tour-content-en="Build and edit RFP responses for the selected document and issuer."
          data-tour-content-ar="ابنِ وعدّل ردود طلب العرض للمستند والجهة المحددين."
          data-tour-position="bottom"
        >
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{t("proposalManagerWorkspace.title")}</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">
            {t("proposalManagerWorkspace.subtitle")}
          </p>
        </div>

        <GrantPursuitPlanPanel
          selectedKey={grantPursuitKey}
          onSelectKey={handleSelectGrantPursuit}
        />

        <section
          className="rounded-[10px] border border-[#D8E0EA] bg-white dark:border-[#2A3548] dark:bg-[#151D2A] p-5 shadow-none space-y-3"
          data-tour="2"
          data-tour-title-en="Issuer & document context"
          data-tour-title-ar="سياق الجهة والمستند"
          data-tour-content-en="Select the issuing company and RFP document so answers and exports stay personalized."
          data-tour-content-ar="اختر الجهة المصدرة ومستند طلب العرض لتبقى الإجابات والتصدير مخصصة."
          data-tour-position="bottom"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2 min-w-0">
              <FiZap className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-gray-900 dark:text-white">
                  {t("proposalManagerWorkspace.issuerProfileTitle")}
                </h2>
                {issuer ? (
                  <p className="text-sm text-gray-600 dark:text-gray-400 mt-0.5">
                    {issuer.name}
                    {issuer.ticker ? ` · ${issuer.ticker}` : ""}
                    {issuer.region ? ` · ${issuer.region}` : ""}
                  </p>
                ) : (
                  <p className="text-sm text-gray-600 dark:text-gray-400 mt-0.5">
                    {t("proposalManagerWorkspace.selectCompanyHint", {
                      defaultValue: "Select the issuing company here to personalize exports and AI context.",
                    })}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {issuer && !companyPickerOpen && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setCompanyPickerOpen(true);
                      setCompanyError("");
                    }}
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    {t("proposalManagerWorkspace.changeCompany")}
                  </button>
                  <button
                    type="button"
                    onClick={clearWorkspaceCompany}
                    className="text-xs font-medium text-gray-500 dark:text-gray-400 hover:underline"
                  >
                    {t("proposalManagerWorkspace.clearCompany", { defaultValue: "Clear" })}
                  </button>
                </>
              )}
            </div>
          </div>

          {(!issuer || companyPickerOpen) && (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">
                {t("proposalManagerWorkspace.selectCompanyLabel", { defaultValue: "Company name or ticker" })}
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                  <input
                    type="text"
                    value={companyQuery}
                    onChange={(e) => {
                      setCompanyQuery(e.target.value);
                      setCompanyError("");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void selectWorkspaceCompany();
                      }
                    }}
                    placeholder={t("proposalManagerWorkspace.selectCompanyPlaceholder", {
                      defaultValue: "e.g. Amazon, AAPL, Microsoft…",
                    })}
                    disabled={companyLoading}
                    className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-white pl-9 pr-3 py-2 text-sm disabled:opacity-60"
                  />
                  {companySuggestions.length > 0 && (
                    <ul className="absolute z-20 mt-1 w-full max-h-56 overflow-auto rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-lg">
                      {companySuggestions.map((c) => (
                        <li key={`${c.ticker}-${c.name}`}>
                          <button
                            type="button"
                            disabled={companyLoading}
                            onClick={() => void selectWorkspaceCompany(c.ticker || c.name)}
                            className="w-full text-left px-3 py-2 text-sm hover:bg-indigo-50 dark:hover:bg-indigo-900/30 text-gray-800 dark:text-gray-100"
                          >
                            <span className="font-medium">{c.name}</span>
                            <span className="text-gray-500 dark:text-gray-400"> · {c.ticker}</span>
                            {c.region ? <span className="text-gray-400 dark:text-gray-500"> · {c.region}</span> : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void selectWorkspaceCompany()}
                  disabled={companyLoading || !companyQuery.trim()}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium shrink-0"
                >
                  {companyLoading
                    ? t("proposalManagerWorkspace.selectCompanyLoading", { defaultValue: "Linking…" })
                    : t("proposalManagerWorkspace.selectCompanyButton", { defaultValue: "Use company" })}
                </button>
                {issuer && companyPickerOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      setCompanyPickerOpen(false);
                      setCompanyQuery("");
                      setCompanyError("");
                    }}
                    className="px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-sm font-medium shrink-0 inline-flex items-center gap-1"
                  >
                    <FiX className="w-4 h-4" />
                    {t("proposalManagerWorkspace.cancel")}
                  </button>
                )}
              </div>
              {companyError && (
                <p className="text-sm text-red-600 dark:text-red-400">{companyError}</p>
              )}
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t("proposalManagerWorkspace.selectCompanyQuickHint", {
                  defaultValue: "Pick from suggestions or type a ticker. Full research stays on Company Intelligence if you need it.",
                })}
              </p>
            </div>
          )}

          {issuer && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{t("proposalManagerWorkspace.issuerOverviewLabel")}</label>
                <textarea
                  value={issuerBrief}
                  onChange={(e) => setIssuerBrief(e.target.value)}
                  rows={5}
                  disabled={disableIssuerTailoring}
                  className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-white px-3 py-2 text-sm disabled:opacity-60"
                />
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white/70 dark:bg-gray-900/40 px-3 py-2 text-sm text-gray-800 dark:text-gray-200">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                  checked={disableIssuerTailoring}
                  onChange={(e) => setDisableIssuerTailoring(e.target.checked)}
                />
                <span>
                  {t(
                    "proposalManagerTechnicalSolutioning.disableTailoring",
                    "Do not tailor this solution to the linked issuer",
                  )}
                </span>
              </label>
            </div>
          )}
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Folders + subfolders (demo, trial, walkthrough) */}
          <section className="min-w-0 overflow-hidden bg-white dark:bg-gray-800 rounded-xl shadow border border-gray-200 dark:border-gray-700 p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                <FiFolder className="text-indigo-500 shrink-0" /> {t("proposalManagerWorkspace.folders")}
              </h2>
            </div>
            <div className="flex flex-wrap gap-2 mb-3">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAddFolder(Boolean(selectedFolderId));
                }}
                placeholder={
                  selectedFolderId
                    ? t("proposalManagerWorkspace.newSubfolderPlaceholder", {
                        defaultValue: "New subfolder name",
                      })
                    : t("proposalManagerWorkspace.newFolderPlaceholder")
                }
                className="min-w-[140px] flex-1 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => handleAddFolder(false)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
                title={t("proposalManagerWorkspace.addRootFolder", { defaultValue: "Add top-level folder" })}
              >
                <FiFolderPlus size={14} /> {t("proposalManagerWorkspace.add")}
              </button>
              <button
                type="button"
                disabled={!selectedFolderId}
                onClick={() => handleAddFolder(true)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
                title={t("proposalManagerWorkspace.addSubfolder", { defaultValue: "Add subfolder under selected" })}
              >
                <FiFolderPlus size={14} /> {t("proposalManagerWorkspace.subfolder", { defaultValue: "Subfolder" })}
              </button>
            </div>
            <ul className="min-w-0 space-y-1 overflow-hidden">
              <li className="min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedFolderId(null)}
                  className={`flex w-full min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm ${selectedFolderId === null ? "bg-indigo-100 dark:bg-indigo-900/40 text-indigo-800 dark:text-indigo-200" : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700"}`}
                >
                  <span className="min-w-0 flex-1 truncate">{t("proposalManagerWorkspace.allDocuments")}</span>
                  <span className="shrink-0 rounded-md bg-gray-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                    {documents.length}
                  </span>
                </button>
              </li>
              {visibleFolderRows.map((f) => {
                const hasChildren = (f.children || []).length > 0;
                const expanded = expandedFolderIds.has(f.id);
                const itemCount = documents.filter((d) => d.folderId === f.id).length;
                return (
                  <li key={f.id} className="min-w-0" style={{ paddingInlineStart: `${Math.min(f.depth, 4) * 10}px` }}>
                    {editingFolderId === f.id ? (
                      <div className="flex min-w-0 items-center gap-2 px-2 py-1">
                        <input
                          type="text"
                          value={newFolderName || f.name}
                          onChange={(e) => setNewFolderName(e.target.value)}
                          className="min-w-0 flex-1 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white px-2 py-1 text-sm"
                        />
                        <button type="button" onClick={() => handleRenameFolder(f.id)} className="shrink-0 text-green-600 text-sm">{t("proposalManagerWorkspace.save")}</button>
                        <button type="button" onClick={() => setEditingFolderId(null)} className="shrink-0 text-gray-500 text-sm">{t("proposalManagerWorkspace.cancel")}</button>
                      </div>
                    ) : (
                      <div className="group flex min-w-0 items-center gap-1">
                        <button
                          type="button"
                          className="shrink-0 p-1 rounded text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 disabled:opacity-30"
                          disabled={!hasChildren}
                          onClick={() => {
                            setExpandedFolderIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(f.id)) next.delete(f.id);
                              else next.add(f.id);
                              return next;
                            });
                          }}
                          aria-label={expanded ? "Collapse" : "Expand"}
                        >
                          {hasChildren ? (expanded ? <FiChevronDown size={14} /> : <FiChevronRight size={14} />) : <span className="inline-block w-3.5" />}
                        </button>
                        <button
                          type="button"
                          title={`${f.name} (${itemCount})`}
                          onClick={() => {
                            setSelectedFolderId(selectedFolderId === f.id ? null : f.id);
                            if (hasChildren) {
                              setExpandedFolderIds((prev) => new Set(prev).add(f.id));
                            }
                          }}
                          className={`min-w-0 flex-1 text-left px-2 py-2 rounded-lg text-sm flex items-start gap-2 ${selectedFolderId === f.id ? "bg-indigo-100 dark:bg-indigo-900/40 text-indigo-800 dark:text-indigo-200" : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700"}`}
                        >
                          <FiFolder className={`mt-0.5 shrink-0 ${f.depth ? "text-amber-400" : "text-amber-500"}`} />
                          <span className="min-w-0 flex-1 break-words whitespace-normal leading-snug">{f.name}</span>
                          <span
                            className="mt-0.5 shrink-0 rounded-md bg-gray-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-gray-600 dark:bg-gray-700 dark:text-gray-300"
                            aria-label={`${itemCount} items`}
                          >
                            {itemCount}
                          </span>
                        </button>
                        <button type="button" onClick={() => { setEditingFolderId(f.id); setNewFolderName(f.name); }} className="shrink-0 p-1.5 rounded text-gray-400 hover:text-indigo-600 opacity-0 group-hover:opacity-100" title={t("proposalManagerWorkspace.rename")}><FiEdit2 size={14} /></button>
                        <button type="button" onClick={() => handleDeleteFolder(f.id)} className="shrink-0 p-1.5 rounded text-gray-400 hover:text-red-600 opacity-0 group-hover:opacity-100" title={t("proposalManagerWorkspace.delete")}><FiTrash2 size={14} /></button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Upload + Document list */}
          <div className="space-y-4 lg:col-span-2">
            <div className="bg-white dark:bg-gray-800 rounded-xl shadow border border-gray-200 dark:border-gray-700 p-4">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                <FiUpload className="text-indigo-500" /> {t("proposalManagerWorkspace.uploadDocument")}
              </h2>
              <div className="flex flex-wrap gap-3 items-end">
                <div>
                  <label className="block text-xs text-gray-500 dark:text-gray-400 mb-1">{t("proposalManagerWorkspace.documentType")}</label>
                  <select
                    value={documentTypeId}
                    onChange={(e) => setDocumentTypeId(e.target.value)}
                    className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white px-3 py-2 text-sm"
                  >
                    {RFP_DOCUMENT_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPT}
                  multiple
                  onChange={handleFileSelect}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium"
                >
                  {uploading ? t("proposalManagerWorkspace.uploading") : t("proposalManagerWorkspace.chooseFile")}
                </button>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">{t("proposalManagerWorkspace.maxSizeNote", { maxMb: MAX_FILE_MB })}</p>
              {scanProgress && (
                <p className="text-xs text-indigo-600 dark:text-indigo-400 mt-2">
                  {t("proposalManagerWorkspace.scanning", { fileName: scanProgress.fileName, page: scanProgress.page, totalPages: scanProgress.totalPages })}
                  {scanProgress.phase === "ocr" ? ` ${t("proposalManagerWorkspace.ocrSuffix")}` : "…"}
                </p>
              )}
            </div>

            <div className="bg-white dark:bg-gray-800 rounded-xl shadow border border-gray-200 dark:border-gray-700 p-4">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                <FiFile className="text-indigo-500" /> {t("proposalManagerWorkspace.documents")}
              </h2>
              {currentDocs.length === 0 ? (
                <p className="text-gray-500 dark:text-gray-400 text-sm">{t("proposalManagerWorkspace.noDocuments")}</p>
              ) : (
                <ul className="space-y-3">
                  {currentDocs.map((doc) => {
                    const typeLabel = RFP_DOCUMENT_TYPES.find((t) => t.id === doc.documentTypeId)?.label || doc.documentTypeId;
                    return (
                      <li
                        key={doc.id}
                        className="border border-gray-200 dark:border-gray-600 rounded-lg p-4 bg-gray-50 dark:bg-gray-700/50"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-medium text-gray-900 dark:text-white truncate">{doc.name}</p>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{typeLabel} · {formatDate(doc.uploadedAt)}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRescan(doc)}
                            disabled={scanningId === doc.id}
                            className="shrink-0 text-sm text-indigo-600 hover:text-indigo-700 disabled:opacity-50"
                          >
                            {scanningId === doc.id ? t("proposalManagerWorkspace.scanningShort") : t("proposalManagerWorkspace.rescan")}
                          </button>
                          <button
                            type="button"
                            onClick={() => { deleteDocument(doc.id); refreshDocs(); }}
                            className="shrink-0 p-1.5 rounded text-gray-400 hover:text-red-600"
                            title={t("proposalManagerWorkspace.remove")}
                          >
                            <FiTrash2 size={16} />
                          </button>
                        </div>
                        <div className="mt-3">
                          <p className="text-xs font-medium text-gray-600 dark:text-gray-300 mb-1">{t("proposalManagerWorkspace.scanResult")}</p>
                          <p className="text-xs text-gray-600 dark:text-gray-400">
                            {t("proposalManagerWorkspace.extractedSummary", { facts: doc.extractedFacts?.length ?? 0, qas: doc.extractedQAs?.length ?? 0 })}
                            {(doc.extractedQAs?.length ?? 0) > 0 && ` ${t("proposalManagerWorkspace.viewInContentHub")}`}
                          </p>
                          {doc.extractedFacts?.length > 0 && (
                            <ul className="flex flex-wrap gap-2 mt-2">
                              {doc.extractedFacts.map((f, i) => (
                                <li key={i} className="px-2 py-1 rounded bg-indigo-100 dark:bg-indigo-900/30 text-indigo-800 dark:text-indigo-200 text-xs">
                                  {humanFactKey(f.key)}: {String(f.value).slice(0, 40)}{String(f.value).length > 40 ? "…" : ""}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>

        <section className="bg-white dark:bg-gray-800 rounded-xl shadow border border-gray-200 dark:border-gray-700 p-4 md:p-6">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                <FiMessageSquare className="text-indigo-500 shrink-0" />
                {t("proposalManagerWorkspace.rfpWorkspace.title")}
              </h2>
              <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                {t("proposalManagerWorkspace.rfpWorkspace.subtitle")}
              </p>
            </div>
          </div>

          <div className="mb-4">
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
              {t("proposalManagerWorkspace.rfpWorkspace.selectDocument")}
            </label>
            <select
              value={rfpId || ""}
              onChange={(e) => setRfpId(e.target.value || null)}
              className="w-full max-w-xl rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white px-3 py-2 text-sm"
            >
              <option value="">{t("proposalManagerWorkspace.rfpWorkspace.selectPlaceholder")}</option>
              {docsForWorkspace.map((d) => {
                const n = d.extractedQAs?.length ?? 0;
                const label =
                  n > 0
                    ? t("proposalManagerWorkspace.rfpWorkspace.optionWithCount", {
                        name: d.name,
                        count: n,
                      })
                    : t("proposalManagerWorkspace.rfpWorkspace.optionTextOnly", { name: d.name });
                return (
                  <option key={d.id} value={d.id}>
                    {label}
                  </option>
                );
              })}
            </select>
          </div>

          {!rfpId ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {t("proposalManagerWorkspace.rfpWorkspace.emptyNoSelection")}
            </p>
          ) : (
            <>
              {(activeRfpDoc?.rawText?.length ?? 0) >= 80 && (
                <div className="mb-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-3">
                    <button
                      type="button"
                      onClick={() => void handleAiSplitAndNumberRequirements()}
                      disabled={aiSplitLoading}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-sm font-medium shrink-0"
                    >
                      {aiSplitLoading ? (
                        <FiRefreshCw className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <FiZap className="w-4 h-4 shrink-0" />
                      )}
                      {aiSplitLoading
                        ? t("proposalManagerWorkspace.rfpWorkspace.aiSplitRunning")
                        : t("proposalManagerWorkspace.rfpWorkspace.aiSplitButton")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExtractStructured()}
                      disabled={structuredExtractLoading || aiSplitLoading}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-800 dark:bg-slate-600 dark:hover:bg-slate-500 disabled:opacity-50 text-white text-sm font-medium shrink-0"
                    >
                      {structuredExtractLoading ? (
                        <FiRefreshCw className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <FiGrid className="w-4 h-4 shrink-0" />
                      )}
                      {structuredExtractLoading
                        ? t("proposalManagerWorkspace.rfpWorkspace.extractStructuredRunning")
                        : t("proposalManagerWorkspace.rfpWorkspace.extractStructuredButton")}
                    </button>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 max-w-2xl leading-relaxed">
                    {t("proposalManagerWorkspace.rfpWorkspace.aiSplitHint")}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 max-w-2xl leading-relaxed">
                    {t("proposalManagerWorkspace.rfpWorkspace.extractStructuredHint")}
                  </p>
                  {structuredExtractError ? (
                    <p className="text-sm text-red-600 dark:text-red-400">{structuredExtractError}</p>
                  ) : null}
                </div>
              )}
              {aiSplitError ? (
                <p className="text-sm text-red-600 dark:text-red-400 mb-3">{aiSplitError}</p>
              ) : null}
              {questions.length === 0 ? (
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  {t("proposalManagerWorkspace.rfpWorkspace.emptyNoQuestions")}
                </p>
              ) : (
                <>
                  {collabStaleNotice ? (
                    <div
                      role="status"
                      className="mb-4 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-950 dark:text-amber-100"
                    >
                      {collabStaleNotice}
                    </div>
                  ) : null}
                  <div className="mb-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <h3 className="text-base font-semibold text-gray-900 dark:text-white truncate pr-2" title={activeRfpDoc?.name}>
                        {t("proposalManagerWorkspace.rfpWorkspace.rfpTitleLabel")}: {activeRfpDoc?.name}
                      </h3>
                      <span className="text-xs font-medium text-gray-500 dark:text-gray-400 tabular-nums">
                        {t("proposalManagerWorkspace.rfpWorkspace.progressLabel", {
                          percent: progressPercent,
                          answered: answeredCount,
                          total: totalQuestions,
                        })}
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-gray-200 dark:bg-gray-600 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-indigo-600 transition-[width] duration-300 ease-out"
                        style={{ width: `${progressPercent}%` }}
                        role="progressbar"
                        aria-valuenow={progressPercent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      />
                    </div>
                  </div>

                  {collabLinkStale ? (
                    <div className="mb-4 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/30 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm text-amber-900 dark:text-amber-100">
                        {t("proposalManagerWorkspace.rfpWorkspace.auditLinkStale")}
                      </p>
                      <button
                        type="button"
                        onClick={handleUnlinkCollab}
                        className="text-sm font-medium text-amber-900 dark:text-amber-100 underline decoration-amber-700/60 hover:decoration-amber-900 dark:hover:decoration-amber-200"
                      >
                        {t("proposalManagerWorkspace.rfpWorkspace.auditUnlinkCollab")}
                      </button>
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 min-h-[min(28rem,62vh)]">
                    <div className="lg:col-span-1 border border-gray-200 dark:border-gray-600 rounded-lg overflow-hidden flex flex-col bg-gray-50 dark:bg-gray-900/30">
                      <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide px-3 py-2 border-b border-gray-200 dark:border-gray-600">
                        {t("proposalManagerWorkspace.rfpWorkspace.questionList")}
                      </p>
                      <ul className="overflow-y-auto flex-1 max-h-[min(32rem,60vh)] divide-y divide-gray-200 dark:divide-gray-600">
                        {questions.map((row, index) => {
                          const key = rfpQuestionKey(index);
                          const answered = Boolean(answers[key]?.trim());
                          const selected = selectedQuestionIndex === index;
                          const qText = row.question || t("proposalManagerWorkspace.rfpWorkspace.untitledQuestion");
                          const cq = collabQuestionByIndex[index];
                          const auditStatus =
                            cq && cq.status && cq.status !== "unassigned"
                              ? t(COLLAB_STATUS_KEYS[cq.status] || COLLAB_STATUS_KEYS.unassigned)
                              : null;
                          return (
                            <li key={key}>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedQuestionIndex(index);
                                  setAiError("");
                                }}
                                title={qText}
                                className={`w-full text-left px-3 py-2.5 text-sm transition-colors ${
                                  selected
                                    ? "bg-indigo-100 dark:bg-indigo-900/50 text-indigo-900 dark:text-indigo-100"
                                    : "text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
                                }`}
                              >
                                <span className="flex items-start gap-2">
                                  <span
                                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                                      answered ? "bg-emerald-500" : "bg-gray-300 dark:bg-gray-600"
                                    }`}
                                    aria-hidden
                                  />
                                  <span className="min-w-0 flex-1 whitespace-normal break-words leading-snug">
                                    <span className="block">{qText}</span>
                                    {auditStatus ? (
                                      <span className="mt-1 inline-block text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200">
                                        {t("proposalManagerWorkspace.rfpWorkspace.auditBadge")}: {auditStatus}
                                      </span>
                                    ) : null}
                                  </span>
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <div className="lg:col-span-2 flex flex-col border border-gray-200 dark:border-gray-600 rounded-lg bg-gray-50/80 dark:bg-gray-900/20 p-4">
                      {selectedQuestionIndex == null ? (
                        <p className="text-sm text-gray-500 dark:text-gray-400 flex-1 flex items-center justify-center min-h-[12rem]">
                          {t("proposalManagerWorkspace.rfpWorkspace.pickQuestion")}
                        </p>
                      ) : (
                        <>
                          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
                            {t("proposalManagerWorkspace.rfpWorkspace.extractedStub")}
                          </p>
                          <p className="text-sm text-gray-700 dark:text-gray-300 mb-3 p-3 rounded-md bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 max-h-[min(14rem,40vh)] min-h-[6rem] overflow-y-auto whitespace-pre-wrap break-words">
                            {workspaceReferenceText(questions[selectedQuestionIndex])}
                          </p>

                          {collabLinked ? (
                            <div className="mb-3 rounded-lg border border-violet-200/90 dark:border-violet-800/80 bg-violet-50/60 dark:bg-violet-950/25 p-3 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs font-semibold text-violet-900 dark:text-violet-100 uppercase tracking-wide">
                                  {t("proposalManagerWorkspace.rfpWorkspace.auditPanelTitle")}
                                </p>
                                {activeRfpDoc?.rfpCollabWorkspaceId ? (
                                  <Link
                                    to={`/app/rfp-collaboration/w/${activeRfpDoc.rfpCollabWorkspaceId}`}
                                    className="text-xs font-medium text-violet-700 dark:text-violet-300 hover:underline"
                                  >
                                    {t("proposalManagerWorkspace.rfpWorkspace.auditOpenHub")}
                                  </Link>
                                ) : null}
                              </div>
                              {(() => {
                                const cq = collabQuestionByIndex[selectedQuestionIndex];
                                if (!cq) {
                                  return (
                                    <p className="text-xs text-violet-800/80 dark:text-violet-200/80">
                                      {t("proposalManagerWorkspace.rfpWorkspace.auditStatusLoading")}
                                    </p>
                                  );
                                }
                                const stLabel = t(
                                  COLLAB_STATUS_KEYS[cq.status] || COLLAB_STATUS_KEYS.unassigned,
                                );
                                return (
                                  <>
                                    <p className="text-xs text-violet-900 dark:text-violet-100">
                                      <span className="font-medium text-violet-950 dark:text-violet-50">
                                        {t("rfpCollaboration.statusLabel")}:
                                      </span>{" "}
                                      {stLabel}
                                      {cq.assignedToName ? (
                                        <>
                                          {" · "}
                                          <span className="font-medium">{t("rfpCollaboration.assignee")}:</span>{" "}
                                          {cq.assignedToName}
                                        </>
                                      ) : null}
                                    </p>
                                    {cq.submittedAnswer?.trim() ? (
                                      <div className="space-y-2">
                                        <p className="text-xs font-medium text-violet-900 dark:text-violet-100">
                                          {t("proposalManagerWorkspace.rfpWorkspace.auditorSubmittedLabel")}
                                        </p>
                                        <div className="text-sm text-gray-800 dark:text-gray-200 max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-violet-200/80 dark:border-violet-800 bg-white/80 dark:bg-gray-900/40 p-2">
                                          {cq.submittedAnswer.trim()}
                                        </div>
                                        <button
                                          type="button"
                                          onClick={handleInsertAuditorResponse}
                                          className="text-xs font-medium text-violet-700 dark:text-violet-300 hover:underline"
                                        >
                                          {t("proposalManagerWorkspace.rfpWorkspace.insertAuditorResponse")}
                                        </button>
                                      </div>
                                    ) : cq.answerDraft?.trim() && cq.status !== "submitted" ? (
                                      <p className="text-xs text-violet-800 dark:text-violet-200/90 italic">
                                        {t("proposalManagerWorkspace.rfpWorkspace.auditDraftInProgress")}
                                      </p>
                                    ) : cq.status === "assigned" || cq.status === "in_progress" ? (
                                      <p className="text-xs text-violet-800 dark:text-violet-200/90">
                                        {t("proposalManagerWorkspace.rfpWorkspace.auditWaitingAuditor")}
                                      </p>
                                    ) : null}
                                  </>
                                );
                              })()}
                            </div>
                          ) : null}

                          <div className="mb-3">
                            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
                              {t("proposalManagerWorkspace.rfpWorkspace.yourAnswer")}
                            </label>
                            <RichTextAnswerEditor
                              valueHtml={
                                selectedKey
                                  ? computedDocumentModel.sections.find((s) => s.id === selectedKey)?.answerHtml || "<p></p>"
                                  : "<p></p>"
                              }
                              placeholder={t("proposalManagerWorkspace.rfpWorkspace.answerPlaceholder")}
                              onChange={(html) => {
                                if (!selectedKey) return;
                                const plain = toPlainTextFromHtml(html);
                                handleAnswerChange(selectedKey, plain);
                                setWorkspaceDocumentModel((prev) => ({
                                  ...prev,
                                  sections: (prev.sections || []).map((s) =>
                                    s.id === selectedKey ? { ...s, answerHtml: html } : s,
                                  ),
                                }));
                              }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleGenerateAiAnswer()}
                              disabled={aiLoading}
                              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium"
                            >
                              {aiLoading ? (
                                <FiRefreshCw className="w-4 h-4 animate-spin shrink-0" />
                              ) : (
                                <FiZap className="w-4 h-4 shrink-0" />
                              )}
                              {aiLoading
                                ? t("proposalManagerWorkspace.rfpWorkspace.aiGenerating")
                                : t("proposalManagerWorkspace.rfpWorkspace.generateWithAi")}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAuditAssignError("");
                                setShowAuditModal(true);
                              }}
                              disabled={auditAssignBusy || collabLinkStale}
                              data-tour="3"
                              data-tour-title-en="Ask team member"
                              data-tour-title-ar="اطلب من عضو الفريق"
                              data-tour-content-en="Assign a question to a company teammate via Team Collab for review."
                              data-tour-content-ar="عيّن سؤالًا لزميل في الشركة عبر تعاون الفريق للمراجعة."
                              data-tour-position="top"
                              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-violet-500/80 dark:border-violet-500 bg-white dark:bg-gray-800 text-violet-800 dark:text-violet-200 hover:bg-violet-50 dark:hover:bg-violet-950/40 disabled:opacity-50 text-sm font-medium"
                            >
                              <FiUserPlus className="w-4 h-4 shrink-0" />
                              {t("rfpCollaboration.askToAudit")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowExportModal(true)}
                              disabled={!canAccess("exportDocx") || workspaceDocExporting || styledDocExporting}
                              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-medium"
                            >
                              {workspaceDocExporting || styledDocExporting
                                ? t("proposalManagerWorkspace.rfpWorkspace.exportPreparing")
                                : t("proposalManagerWorkspace.rfpWorkspace.downloadDocument")}
                            </button>
                            <button
                              type="button"
                              onClick={() => void openEmailModal()}
                              disabled={emailSending}
                              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#3D4F66]/40 bg-white dark:bg-gray-800 text-[#3D4F66] dark:text-[#B8C5D6] hover:bg-[#EEF2F6] dark:hover:bg-gray-700 disabled:opacity-50 text-sm font-medium"
                            >
                              <FiMail className="w-4 h-4 shrink-0" />
                              {t("proposalManagerWorkspace.rfpWorkspace.sendByEmail", {
                                defaultValue: "Send by email",
                              })}
                            </button>
                          </div>
                          {aiError ? (
                            <p className="mt-2 text-sm text-red-600 dark:text-red-400">{aiError}</p>
                          ) : null}
                          {workspaceDocumentSyncError ? (
                            <p className="mt-2 text-sm text-red-600 dark:text-red-400">{workspaceDocumentSyncError}</p>
                          ) : null}
                        </>
                      )}
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </section>
      </div>
      {showExportModal ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4">
          <div
            className="w-full max-w-3xl rounded-2xl border border-gray-200/90 dark:border-gray-600/80 bg-white dark:bg-gray-900 shadow-2xl shadow-indigo-950/10 dark:shadow-black/40 overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-modal-title"
          >
            <div className="relative px-6 pt-6 pb-2 bg-gradient-to-br from-gray-50 via-white to-emerald-50/30 dark:from-gray-900 dark:via-gray-900 dark:to-emerald-950/20 border-b border-gray-100 dark:border-gray-800">
              <div className="absolute top-0 right-0 w-40 h-40 rounded-full bg-emerald-400/10 dark:bg-emerald-500/5 blur-3xl pointer-events-none" />
              <div className="absolute bottom-0 left-0 w-32 h-32 rounded-full bg-indigo-400/10 dark:bg-indigo-500/5 blur-2xl pointer-events-none" />
              <h3 id="export-modal-title" className="relative text-xl font-bold tracking-tight text-gray-900 dark:text-white">
                {t("proposalManagerWorkspace.rfpWorkspace.exportModalTitle")}
              </h3>
              <p className="relative text-sm text-gray-600 dark:text-gray-400 mt-1.5 max-w-xl">
                {t("proposalManagerWorkspace.rfpWorkspace.exportModalSubtitle")}
              </p>
            </div>

            <div className="p-5 sm:p-6">
              <div
                className={`grid grid-cols-1 gap-4 md:gap-5 ${
                  showStyledDocumentExport ? "md:grid-cols-2" : "max-w-md mx-auto"
                }`}
              >
                {/* Simple Q&A */}
                <div className="group flex flex-col rounded-[10px] border border-[#D8E0EA] bg-white dark:border-[#2A3548] dark:bg-[#151D2A] shadow-none transition-colors duration-200 hover:border-[#3D4F66]/35 dark:hover:border-[#8FA3B8]/40">
                  <div className="p-4 pb-0">
                    <ExportSimpleFormatThumbnail className="h-[7.5rem] w-full" />
                  </div>
                  <div className="flex flex-col flex-1 p-4 pt-3">
                    <p className="text-base font-semibold text-gray-900 dark:text-white leading-snug">
                      {t("proposalManagerWorkspace.rfpWorkspace.exportOptionSimpleTitle")}
                    </p>
                    <p className="text-xs text-gray-600 dark:text-gray-400 mt-2 leading-relaxed flex-1">
                      {t("proposalManagerWorkspace.rfpWorkspace.exportOptionSimpleDescription")}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleDownloadWorkspaceDocument()}
                      disabled={!canAccess("exportDocx") || workspaceDocExporting || styledDocExporting || !workspaceDocId}
                      className="mt-4 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[10px] bg-[#3D4F66] hover:bg-[#2A3548] disabled:opacity-50 text-white text-sm font-semibold shadow-none transition dark:bg-[#8FA3B8] dark:text-[#0B1017] dark:hover:bg-[#B8C5D6]"
                    >
                      {workspaceDocExporting
                        ? t("proposalManagerWorkspace.rfpWorkspace.exportPreparing")
                        : t("proposalManagerWorkspace.rfpWorkspace.exportDownloadSimple")}
                    </button>
                  </div>
                </div>

                {/* Styled proposal — Marln DXC template; demo proposal_manager login only */}
                {showStyledDocumentExport ? (
                <div className="group relative flex flex-col rounded-[10px] border border-[#D8E0EA] bg-white dark:border-[#2A3548] dark:bg-[#151D2A] shadow-none transition-colors duration-200 hover:border-[#3D4F66]/35 dark:hover:border-[#8FA3B8]/40">
                  <span className="absolute top-3 end-3 z-10 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-900 dark:bg-indigo-500/25 dark:text-indigo-100 ring-1 ring-indigo-300/50 dark:ring-indigo-500/30">
                    {t("proposalManagerWorkspace.rfpWorkspace.exportOptionStyledBadge")}
                  </span>
                  <div className="p-4 pb-0">
                    <ExportStyledFormatThumbnail className="h-[7.5rem] w-full" />
                  </div>
                  <div className="flex flex-col flex-1 p-4 pt-3">
                    <p className="text-base font-semibold text-gray-900 dark:text-white leading-snug">
                      {t("proposalManagerWorkspace.rfpWorkspace.exportOptionStyledTitle")}
                    </p>
                    <p className="text-xs text-gray-600 dark:text-gray-400 mt-2 leading-relaxed flex-1">
                      {t("proposalManagerWorkspace.rfpWorkspace.exportOptionStyledDescription")}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleDownloadStyledWorkspaceDocument()}
                      disabled={
                        !showStyledDocumentExport ||
                        styledDocExporting ||
                        workspaceDocExporting ||
                        !workspaceDocId ||
                        answeredCount === 0
                      }
                      className="mt-4 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[10px] bg-[#3D4F66] hover:bg-[#2A3548] disabled:opacity-50 text-white text-sm font-semibold shadow-none transition dark:bg-[#8FA3B8] dark:text-[#0B1017] dark:hover:bg-[#B8C5D6]"
                    >
                      {styledDocExporting
                        ? t("proposalManagerWorkspace.rfpWorkspace.exportStyledPreparing")
                        : t("proposalManagerWorkspace.rfpWorkspace.exportDownloadStyled")}
                    </button>
                  </div>
                </div>
                ) : null}
              </div>

              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    if (!workspaceDocExporting && !styledDocExporting) setShowExportModal(false);
                  }}
                  className="px-4 py-2 rounded-xl border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition"
                >
                  {t("proposalManagerWorkspace.cancel")}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {showEmailModal ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4">
          <div
            className="w-full max-w-lg rounded-2xl border border-gray-200/90 dark:border-gray-600/80 bg-white dark:bg-gray-900 shadow-2xl overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby="email-modal-title"
          >
            <div className="px-6 pt-6 pb-3 border-b border-gray-100 dark:border-gray-800">
              <h3 id="email-modal-title" className="text-xl font-bold tracking-tight text-gray-900 dark:text-white">
                {t("proposalManagerWorkspace.rfpWorkspace.emailModalTitle", {
                  defaultValue: "Send by email",
                })}
              </h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 mt-1.5">
                {t("proposalManagerWorkspace.rfpWorkspace.emailModalSubtitle", {
                  defaultValue:
                    "Email the original uploaded RFP/grant or a completed response export to a designated address.",
                })}
              </p>
              {emailConfigured === false ? (
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                  {t("proposalManagerWorkspace.rfpWorkspace.emailNotConfigured", {
                    defaultValue:
                      "Email is not configured on the server. Set RESEND_API_KEY (and RESEND_FROM) on the backend.",
                  })}
                </p>
              ) : null}
            </div>

            <div className="p-5 sm:p-6 space-y-4">
              <fieldset>
                <legend className="text-sm font-medium text-gray-800 dark:text-gray-200 mb-2">
                  {t("proposalManagerWorkspace.rfpWorkspace.emailAttachmentLabel", {
                    defaultValue: "Attachment",
                  })}
                </legend>
                <div className="space-y-2">
                  <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <input
                      type="radio"
                      name="email-kind"
                      className="mt-1"
                      checked={emailKind === "original"}
                      onChange={() => setEmailKind("original")}
                      disabled={!originalFileForEmail?.dataUrl}
                    />
                    <span>
                      <span className="font-medium">
                        {t("proposalManagerWorkspace.rfpWorkspace.emailKindOriginal", {
                          defaultValue: "Original uploaded file",
                        })}
                      </span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        {originalFileForEmail?.dataUrl
                          ? originalFileForEmail.name || activeRfpDoc?.name
                          : t("proposalManagerWorkspace.rfpWorkspace.emailOriginalUnavailable", {
                              defaultValue: "Unavailable — re-upload the file in this session",
                            })}
                      </span>
                      {originalFileForEmail?.dataUrl ? (
                        <a
                          href={originalFileForEmail.dataUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-[#635BFF] underline underline-offset-2"
                        >
                          {t("proposalManagerWorkspace.rfpWorkspace.emailViewOriginal", {
                            defaultValue: "View / open file",
                          })}
                        </a>
                      ) : null}
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <input
                      type="radio"
                      name="email-kind"
                      className="mt-1"
                      checked={emailKind === "simple"}
                      onChange={() => setEmailKind("simple")}
                      disabled={!workspaceDocId || !canAccess("exportDocx")}
                    />
                    <span>
                      <span className="font-medium">
                        {t("proposalManagerWorkspace.rfpWorkspace.emailKindSimple", {
                          defaultValue: "Standard Q&A export (Word)",
                        })}
                      </span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        {t("proposalManagerWorkspace.rfpWorkspace.exportOptionSimpleDescription")}
                      </span>
                    </span>
                  </label>
                  {showStyledDocumentExport ? (
                    <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                      <input
                        type="radio"
                        name="email-kind"
                        className="mt-1"
                        checked={emailKind === "styled"}
                        onChange={() => setEmailKind("styled")}
                        disabled={!workspaceDocId || answeredCount === 0}
                      />
                      <span>
                        <span className="font-medium">
                          {t("proposalManagerWorkspace.rfpWorkspace.emailKindStyled", {
                            defaultValue: "Styled proposal export (Word)",
                          })}
                        </span>
                        <span className="block text-xs text-gray-500 dark:text-gray-400">
                          {t("proposalManagerWorkspace.rfpWorkspace.exportOptionStyledDescription")}
                        </span>
                      </span>
                    </label>
                  ) : null}
                </div>
              </fieldset>

              <div>
                <label className="block text-sm font-medium text-gray-800 dark:text-gray-200 mb-1">
                  {t("proposalManagerWorkspace.rfpWorkspace.emailToLabel", {
                    defaultValue: "To",
                  })}{" "}
                  <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-gray-100 outline-none focus:border-[#635BFF]"
                  autoComplete="email"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-800 dark:text-gray-200 mb-1">
                  {t("proposalManagerWorkspace.rfpWorkspace.emailSubjectLabel", {
                    defaultValue: "Subject",
                  })}
                </label>
                <input
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  placeholder={t("proposalManagerWorkspace.rfpWorkspace.emailSubjectPlaceholder", {
                    defaultValue: "Optional — defaults to the file name",
                  })}
                  className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-gray-100 outline-none focus:border-[#635BFF]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-800 dark:text-gray-200 mb-1">
                  {t("proposalManagerWorkspace.rfpWorkspace.emailMessageLabel", {
                    defaultValue: "Message",
                  })}
                </label>
                <textarea
                  value={emailMessage}
                  onChange={(e) => setEmailMessage(e.target.value)}
                  rows={3}
                  placeholder={t("proposalManagerWorkspace.rfpWorkspace.emailMessagePlaceholder", {
                    defaultValue: "Optional note to the recipient",
                  })}
                  className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-gray-100 outline-none focus:border-[#635BFF] resize-y"
                />
              </div>

              {emailError ? (
                <p className="text-sm text-red-600 dark:text-red-400">{emailError}</p>
              ) : null}
              {emailSuccess ? (
                <p className="text-sm text-emerald-700 dark:text-emerald-300">{emailSuccess}</p>
              ) : null}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (!emailSending) setShowEmailModal(false);
                  }}
                  className="px-4 py-2 rounded-xl border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition"
                >
                  {t("proposalManagerWorkspace.cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSendWorkspaceEmail()}
                  disabled={emailSending}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#201A44] hover:bg-[#181838] disabled:opacity-50 text-white text-sm font-semibold"
                >
                  <FiMail className="w-4 h-4" />
                  {emailSending
                    ? t("proposalManagerWorkspace.rfpWorkspace.emailSending", {
                        defaultValue: "Sending…",
                      })
                    : t("proposalManagerWorkspace.rfpWorkspace.emailSendButton", {
                        defaultValue: "Send email",
                      })}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {showStructuredModal && structuredExtractResult ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-3xl max-h-[85vh] overflow-hidden flex flex-col rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-xl">
            <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700 shrink-0">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                {t("proposalManagerWorkspace.rfpWorkspace.structuredModalTitle")}
              </h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                {t("proposalManagerWorkspace.rfpWorkspace.structuredModalSummary", {
                  tables: structuredExtractResult.tables?.length ?? 0,
                  figures: structuredExtractResult.figures?.length ?? 0,
                })}
              </p>
            </div>
            <div className="overflow-y-auto flex-1 px-5 py-4 space-y-6 text-sm">
              {(structuredExtractResult.tables?.length ?? 0) === 0 ? (
                <p className="text-gray-500 dark:text-gray-400">{t("proposalManagerWorkspace.rfpWorkspace.structuredNoTables")}</p>
              ) : (
                <div className="space-y-4">
                  {structuredExtractResult.tables.map((tbl) => {
                    const headers = tbl.headers || [];
                    const rows = tbl.rows || [];
                    return (
                    <div key={tbl.id} className="rounded-lg border border-gray-200 dark:border-gray-600 overflow-hidden">
                      <p className="px-3 py-2 bg-gray-50 dark:bg-gray-900/50 text-xs font-semibold text-gray-700 dark:text-gray-300">
                        {tbl.id}
                        {tbl.title ? ` · ${tbl.title}` : ""}
                      </p>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr>
                              {headers.map((h, i) => (
                                <th key={i} className="border border-gray-200 dark:border-gray-600 px-2 py-1 font-semibold text-gray-800 dark:text-gray-200">
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((row, ri) => (
                              <tr key={ri}>
                                {headers.map((_, ci) => (
                                  <td key={ci} className="border border-gray-200 dark:border-gray-600 px-2 py-1 text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words max-w-xs">
                                    {row?.[ci] ?? ""}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
              {(structuredExtractResult.figures?.length ?? 0) === 0 ? (
                <p className="text-gray-500 dark:text-gray-400">{t("proposalManagerWorkspace.rfpWorkspace.structuredNoFigures")}</p>
              ) : (
                <ul className="space-y-3">
                  {structuredExtractResult.figures.map((fig) => (
                    <li key={fig.id} className="rounded-lg border border-gray-200 dark:border-gray-600 p-3">
                      <p className="font-medium text-gray-900 dark:text-white">{fig.caption}</p>
                      <p className="mt-1 text-gray-600 dark:text-gray-400 whitespace-pre-wrap">{fig.description}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-700 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setShowStructuredModal(false)}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
              >
                {t("proposalManagerWorkspace.rfpWorkspace.structuredModalClose")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showAuditModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            className="w-full max-w-md rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-xl p-5"
            role="dialog"
            aria-labelledby="audit-modal-title"
          >
            <h3 id="audit-modal-title" className="text-lg font-semibold text-gray-900 dark:text-white">
              {t("proposalManagerWorkspace.rfpWorkspace.auditModalTitle")}
            </h3>
            <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
              {t("proposalManagerWorkspace.rfpWorkspace.auditModalSubtitle")}
            </p>
            {auditAssignError ? (
              <p className="mt-3 text-sm text-red-600 dark:text-red-400">{auditAssignError}</p>
            ) : null}
            <label className="block mt-4 text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
              {t("proposalManagerWorkspace.rfpWorkspace.auditSelectAuditor")}
            </label>
            <select
              value={selectedAuditorId}
              onChange={(e) => setSelectedAuditorId(e.target.value)}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-white px-3 py-2 text-sm"
            >
              {auditAuditors.length === 0 ? (
                <option value="">{t("proposalManagerWorkspace.rfpWorkspace.auditNoAuditors")}</option>
              ) : (
                auditAuditors.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name || a.email}
                  </option>
                ))
              )}
            </select>
            {auditAuditors.length === 0 ? (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                {t(
                  "rfpCollaboration.noAuditorsHint",
                  "No team members available yet. Add people in Manage Team (or User Management), then refresh.",
                )}
              </p>
            ) : null}
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!auditAssignBusy) setShowAuditModal(false);
                }}
                className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-sm"
              >
                {t("proposalManagerWorkspace.cancel")}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmAssignAudit()}
                disabled={auditAssignBusy || !selectedAuditorId || auditAuditors.length === 0}
                className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-sm font-medium"
              >
                {auditAssignBusy
                  ? t("proposalManagerWorkspace.rfpWorkspace.auditAssigning")
                  : t("proposalManagerWorkspace.rfpWorkspace.auditConfirmAssign")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

