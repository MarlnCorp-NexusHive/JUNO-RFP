/**
 * Proposal Manager: localStorage-backed storage for Workspace (folders, documents, extracted data)
 * and Content Hub (Q&As with tags, response document sections).
 * Shared so Workspace-extracted Q&As appear in Content Hub.
 * Trial mode: keys are namespaced by tenantId via scopedStorageKey.
 */

import {
  BOILERPLATE_FOLDER_ID,
  BOILERPLATE_FOLDER_NAME,
  BOILERPLATE_PACK,
  BOILERPLATE_QAS,
  packToExtractedQAs,
  packToPlainText,
} from "../data/boilerplateCapabilities.js";
import { scopedStorageKey } from "../../../services/tenantScopedStorage.js";
import { getTrialTenantId, isTrialMode } from "../../../services/trialAuthSession.js";
import { persistTrialFeatureData, canUseTrialFeatures, fetchTrialFeature } from "../../../services/trialFeatureApi.js";
import {
  fetchQaLibraryFromServer,
  pushQaItemsToServer,
  patchQaItemOnServer,
  deleteQaItemOnServer,
  deleteQaItemsForSourceOnServer,
} from "../../../services/contentHubApi.js";

const KEYS = {
  FOLDERS: "proposal_manager_workspace_folders",
  DOCUMENTS: "proposal_manager_workspace_documents",
  CONTENT_HUB_QA: "proposal_manager_content_hub_qa",
  RESPONSE_SECTIONS: "proposal_manager_response_sections",
};

export const CONTENT_HUB_CHANGED_EVENT = "juno-content-hub-changed";
export const CONTENT_HUB_SYNC_ERROR_EVENT = "juno-content-hub-sync-error";
export const WORKSPACE_DOCS_CHANGED_EVENT = "juno-workspace-docs-changed";

// ——— Trial Q&A sync: per-item writes, applied in order, errors surfaced ———
let contentHubSyncQueue = Promise.resolve();
let contentHubPending = 0;
let contentHubNeedsResync = false;
// Last failed write, kept so the resync warning can show it together (one banner, both messages).
let contentHubLastSaveError = "";

function notifyContentHubSyncError(message) {
  try {
    window.dispatchEvent(new CustomEvent(CONTENT_HUB_SYNC_ERROR_EVENT, { detail: { message } }));
  } catch {
    /* ignore */
  }
}

function errorDetailOf(err) {
  return err?.response?.data?.error || err?.message || "network error";
}

/** Reload the library from the server. If the server can't be reached, keep the local copy. */
async function resyncContentHubFromServer() {
  try {
    const list = await fetchQaLibraryFromServer();
    localStorage.setItem(scopedStorageKey(KEYS.CONTENT_HUB_QA), JSON.stringify(list));
    contentHubLastSaveError = "";
    notifyContentHubChanged();
    return true;
  } catch (err) {
    console.warn("[content-hub] resync failed; keeping local copy:", errorDetailOf(err));
    const reconnect =
      "Content Hub could not reach the server. Changes shown here are not saved yet. Reconnect and reopen Content Hub.";
    notifyContentHubSyncError([contentHubLastSaveError, reconnect].filter(Boolean).join(" "));
    return false;
  }
}

/**
 * Queue one server write for trial tenants. Writes run one at a time so an edit can't
 * reach the server before the add it depends on. A failed write is reported, then the
 * list is reloaded from the server once the queue is empty.
 */
function enqueueContentHubSync(label, op) {
  if (!canUseTrialFeatures()) return;
  const scope = scopedStorageKey(KEYS.CONTENT_HUB_QA);
  contentHubPending += 1;
  contentHubSyncQueue = contentHubSyncQueue
    .then(() => scope === scopedStorageKey(KEYS.CONTENT_HUB_QA) ? op() : undefined)
    .catch((err) => {
      if (scope !== scopedStorageKey(KEYS.CONTENT_HUB_QA)) return;
      contentHubNeedsResync = true;
      const detail = errorDetailOf(err);
      console.warn(`[content-hub] ${label} failed:`, detail);
      contentHubLastSaveError = `Could not save this Q&A change (${label}): ${detail}.`;
      notifyContentHubSyncError(contentHubLastSaveError);
    })
    .then(async () => {
      contentHubPending -= 1;
      if (contentHubPending === 0 && contentHubNeedsResync) {
        contentHubNeedsResync = false;
        await resyncContentHubFromServer();
      }
    });
}

/** Resolves once every queued Content Hub write has reached the server (or failed). */
export function flushContentHubSync() {
  return contentHubSyncQueue;
}

function notifyContentHubChanged() {
  try {
    window.dispatchEvent(new CustomEvent(CONTENT_HUB_CHANGED_EVENT));
  } catch {
    /* ignore */
  }
}

function notifyWorkspaceDocsChanged() {
  try {
    window.dispatchEvent(new CustomEvent(WORKSPACE_DOCS_CHANGED_EVENT));
  } catch {
    /* ignore */
  }
}

function load(key, defaultValue = []) {
  try {
    const raw = localStorage.getItem(scopedStorageKey(key));
    return raw ? JSON.parse(raw) : defaultValue;
  } catch {
    return defaultValue;
  }
}

/** @returns {boolean} false when localStorage quota/write failed */
function save(key, data) {
  let ok = true;
  try {
    localStorage.setItem(scopedStorageKey(key), JSON.stringify(data));
  } catch (e) {
    ok = false;
    console.warn("proposalManagerStorage save failed", key, e);
  }
  if (canUseTrialFeatures()) {
    if (key === KEYS.FOLDERS || key === KEYS.DOCUMENTS) {
      // Never sync huge fileDataUrl blobs to the trial feature API — strip for network persist
      const folders = key === KEYS.FOLDERS ? data : load(KEYS.FOLDERS, []);
      const documentsRaw = key === KEYS.DOCUMENTS ? data : load(KEYS.DOCUMENTS, []);
      const documents = Array.isArray(documentsRaw)
        ? documentsRaw.map((d) => {
            if (!d?.fileDataUrl) return d;
            const { fileDataUrl: _omit, ...rest } = d;
            return rest;
          })
        : [];
      void persistTrialFeatureData("workspace", { folders, documents });
    }
    if (key === KEYS.CONTENT_HUB_QA) {
      // Q&A items are synced one by one (see enqueueContentHubSync); never PUT the whole list here.
      notifyContentHubChanged();
    }
  } else if (key === KEYS.CONTENT_HUB_QA) {
    notifyContentHubChanged();
  }
  return ok;
}

// ——— Folders ———
export function getFolders() {
  return load(KEYS.FOLDERS);
}

export function saveFolders(folders) {
  save(KEYS.FOLDERS, folders);
}

export function addFolder(name, parentId = null) {
  const folders = getFolders();
  const cleanName = String(name || "").trim() || "New folder";
  const parent = parentId ? folders.find((f) => f.id === parentId) : null;
  const id = `folder_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  folders.push({
    id,
    name: cleanName,
    parentId: parent ? parent.id : null,
    createdAt: new Date().toISOString(),
  });
  saveFolders(folders);
  return id;
}

export function updateFolder(id, name) {
  const folders = getFolders().map((f) => (f.id === id ? { ...f, name } : f));
  saveFolders(folders);
}

/** All descendant folder ids (children, grandchildren, …), excluding the root id itself. */
export function listDescendantFolderIds(folderId, folders = getFolders()) {
  const byParent = new Map();
  for (const f of folders) {
    const pid = f.parentId || null;
    if (!byParent.has(pid)) byParent.set(pid, []);
    byParent.get(pid).push(f.id);
  }
  const out = [];
  const stack = [...(byParent.get(folderId) || [])];
  while (stack.length) {
    const id = stack.pop();
    out.push(id);
    const kids = byParent.get(id) || [];
    for (const k of kids) stack.push(k);
  }
  return out;
}

/**
 * Nested tree for sidebar rendering.
 * @returns {{ id, name, parentId, createdAt, depth, children }[]}
 */
export function buildFolderTree(folders = getFolders()) {
  const list = Array.isArray(folders) ? folders : [];
  const nodes = new Map(
    list.map((f) => [
      f.id,
      {
        id: f.id,
        name: f.name,
        parentId: f.parentId || null,
        createdAt: f.createdAt,
        depth: 0,
        children: [],
      },
    ]),
  );
  const roots = [];
  for (const node of nodes.values()) {
    if (node.parentId && nodes.has(node.parentId)) {
      nodes.get(node.parentId).children.push(node);
    } else {
      node.parentId = null;
      roots.push(node);
    }
  }
  const assignDepth = (arr, depth) => {
    arr.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    for (const n of arr) {
      n.depth = depth;
      assignDepth(n.children, depth + 1);
    }
  };
  assignDepth(roots, 0);
  return roots;
}

/** Flatten tree into display rows with depth. */
export function flattenFolderTree(tree = buildFolderTree()) {
  const rows = [];
  const walk = (nodes) => {
    for (const n of nodes) {
      rows.push(n);
      if (n.children?.length) walk(n.children);
    }
  };
  walk(tree);
  return rows;
}

/**
 * Delete a folder and all nested subfolders.
 * Documents in those folders are moved to folderId null (All documents).
 */
export function deleteFolder(id) {
  const folders = getFolders();
  const removeIds = new Set([id, ...listDescendantFolderIds(id, folders)]);
  saveFolders(folders.filter((f) => !removeIds.has(f.id)));
  const docs = getDocuments();
  let changed = false;
  const nextDocs = docs.map((d) => {
    if (d.folderId && removeIds.has(d.folderId)) {
      changed = true;
      return { ...d, folderId: null };
    }
    return d;
  });
  if (changed) saveDocuments(nextDocs);
  return [...removeIds];
}

// ——— Documents (Workspace) ———
export function getDocuments() {
  return load(KEYS.DOCUMENTS);
}

export function saveDocuments(docs) {
  save(KEYS.DOCUMENTS, docs);
  notifyWorkspaceDocsChanged();
}

/** In-memory fallback when localStorage cannot hold original file bytes (quota / large PDFs). */
const sessionFileBytes = new Map();

/** Prefer persisting originals under this raw size (~2 MB base64) so it fits browser ~5 MB localStorage quota reliably; larger files stay in sessionFileBytes. */
export const WORKSPACE_FILE_PERSIST_MAX_BYTES = Math.floor(1.5 * 1024 * 1024);

export function stashWorkspaceFileBytes(docId, payload) {
  if (!docId || !payload?.dataUrl) return;
  sessionFileBytes.set(scopedStorageKey(String(docId)), {
    dataUrl: String(payload.dataUrl),
    name: String(payload.name || ""),
    fileType: String(payload.fileType || ""),
  });
}

export function getWorkspaceFileBytes(docId) {
  const id = String(docId || "");
  if (!id) return null;
  const fromSession = sessionFileBytes.get(scopedStorageKey(id));
  if (fromSession?.dataUrl) return fromSession;
  const doc = getDocuments().find((d) => d.id === id);
  if (doc?.fileDataUrl) {
    return {
      dataUrl: String(doc.fileDataUrl),
      name: String(doc.name || ""),
      fileType: String(doc.fileType || ""),
    };
  }
  return null;
}

export function clearWorkspaceFileBytes(docId) {
  if (docId) sessionFileBytes.delete(scopedStorageKey(String(docId)));
}

export function addDocument({
  folderId,
  name,
  fileType,
  documentTypeId,
  uploadedAt,
  extractedFacts = [],
  extractedQAs = [],
  rawText = "",
  fileDataUrl = "",
  fileByteLength = 0,
}) {
  const docs = getDocuments();
  const id = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const dataUrl = typeof fileDataUrl === "string" ? fileDataUrl : "";
  const bytes = Number(fileByteLength) || 0;
  const persistOriginal =
    Boolean(dataUrl) && (!bytes || bytes <= WORKSPACE_FILE_PERSIST_MAX_BYTES);

  const doc = {
    id,
    folderId: folderId || null,
    name,
    fileType,
    documentTypeId,
    uploadedAt: uploadedAt || new Date().toISOString(),
    extractedFacts,
    extractedQAs,
    rawText: rawText ? rawText.slice(0, 50000) : "", // cap for localStorage
  };
  if (persistOriginal) {
    doc.fileDataUrl = dataUrl;
    doc.fileByteLength = bytes || undefined;
  }
  docs.push(doc);

  if (dataUrl) {
    stashWorkspaceFileBytes(id, { dataUrl, name, fileType });
  }

  const saved = save(KEYS.DOCUMENTS, docs);
  notifyWorkspaceDocsChanged();
  if (!saved && persistOriginal) {
    // Quota: keep session stash, persist metadata without fileDataUrl
    const withoutFile = docs.map((d) => {
      if (d.id !== id) return d;
      const { fileDataUrl: _drop, ...rest } = d;
      return rest;
    });
    save(KEYS.DOCUMENTS, withoutFile);
    notifyWorkspaceDocsChanged();
  }
  return id;
}

export function updateDocument(id, updates) {
  const docs = getDocuments().map((d) => (d.id === id ? { ...d, ...updates } : d));
  saveDocuments(docs);
}

export function deleteDocument(id) {
  clearWorkspaceFileBytes(id);
  saveDocuments(getDocuments().filter((d) => d.id !== id));
}

// ——— Content Hub Q&As (shared with Workspace extractions) ———
export function getContentHubQAs() {
  return load(KEYS.CONTENT_HUB_QA);
}

export function saveContentHubQAs(qas) {
  save(KEYS.CONTENT_HUB_QA, qas);
}

export function addContentHubQA({ question, answer, tags = [], sourceDocumentId = null }) {
  const qas = getContentHubQAs();
  const id = `qa_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const item = {
    id,
    question,
    answer,
    tags: Array.isArray(tags) ? [...tags] : [],
    sourceDocumentId,
    createdAt: new Date().toISOString(),
  };
  qas.push(item);
  saveContentHubQAs(qas);
  enqueueContentHubSync("add Q&A", () => pushQaItemsToServer(item));
  return id;
}

/**
 * Upsert a Workspace RFP response into the Content Hub Q&A library.
 * Matches by workspaceResponseKey+sourceDocumentId when available, else normalized question.
 * @returns {string|null} qa id, or null if skipped
 */
export function upsertWorkspaceAnswerInContentHub({
  question,
  answer,
  sourceDocumentId = null,
  workspaceResponseKey = null,
  tags = ["RFP Response", "Workspace"],
} = {}) {
  const qText = String(question || "").trim();
  const aText = String(answer || "").trim();
  if (!qText || aText.length < 12) return null;

  const mergedTags = [
    ...new Set(
      (Array.isArray(tags) ? tags : [])
        .map((t) => String(t).trim())
        .filter(Boolean),
    ),
  ].slice(0, 10);
  const tagList = mergedTags.length ? mergedTags : ["RFP Response", "Workspace"];
  const normQ = qText.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 240);

  const qas = getContentHubQAs();
  let idx = -1;
  if (workspaceResponseKey && sourceDocumentId) {
    idx = qas.findIndex(
      (q) =>
        q.workspaceResponseKey === workspaceResponseKey &&
        q.sourceDocumentId === sourceDocumentId,
    );
  }
  if (idx < 0) {
    idx = qas.findIndex((q) => {
      const qk = String(q.question || "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 240);
      if (qk !== normQ) return false;
      if (sourceDocumentId && q.sourceDocumentId && q.sourceDocumentId !== sourceDocumentId) {
        return false;
      }
      return true;
    });
  }

  if (idx >= 0) {
    const prev = qas[idx];
    if (String(prev.answer || "").trim() === aText && String(prev.question || "").trim() === qText) {
      return prev.id;
    }
    qas[idx] = {
      ...prev,
      question: qText,
      answer: aText,
      tags: [...new Set([...(prev.tags || []), ...tagList])].slice(0, 10),
      sourceDocumentId: sourceDocumentId || prev.sourceDocumentId || null,
      workspaceResponseKey: workspaceResponseKey || prev.workspaceResponseKey || null,
      updatedAt: new Date().toISOString(),
    };
    saveContentHubQAs(qas);
    const changed = qas[idx];
    enqueueContentHubSync("update Q&A", () => pushQaItemsToServer(changed));
    return qas[idx].id;
  }

  const id = `qa_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const item = {
    id,
    question: qText,
    answer: aText,
    tags: tagList,
    sourceDocumentId: sourceDocumentId || null,
    workspaceResponseKey: workspaceResponseKey || null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  qas.push(item);
  saveContentHubQAs(qas);
  enqueueContentHubSync("save RFP answer", () => pushQaItemsToServer(item));
  return id;
}

export function updateContentHubQA(id, updates) {
  const qas = getContentHubQAs().map((q) => (q.id === id ? { ...q, ...updates } : q));
  saveContentHubQAs(qas);
  enqueueContentHubSync("edit Q&A", () => patchQaItemOnServer(id, updates));
}

export function deleteContentHubQA(id) {
  saveContentHubQAs(getContentHubQAs().filter((q) => q.id !== id));
  enqueueContentHubSync("delete Q&A", async () => {
    try {
      await deleteQaItemOnServer(id);
    } catch (err) {
      // Already gone on the server (e.g. never synced): nothing to delete.
      if (err?.response?.status !== 404) throw err;
    }
  });
}

// Append extracted Q&As from Workspace / Source Docs (merge tags with document-type tags)
export function appendExtractedQAs(extractedQAs, documentTypeId, sourceDocumentId, documentTypeToTags) {
  const tagFromType = documentTypeToTags?.[documentTypeId] || ["General"];
  const qas = getContentHubQAs();
  const existingKeys = new Set(
    qas.map((q) =>
      String(q.question || "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 240),
    ),
  );
  let added = 0;
  const newItems = [];
  (extractedQAs || []).forEach(({ question, answer, tags }) => {
    const qText = String(question || "").trim() || "(No question text)";
    const key = qText.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 240);
    if (existingKeys.has(key)) return;
    existingKeys.add(key);
    const id = `qa_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const mergedTags = [
      ...new Set([
        ...(Array.isArray(tags) ? tags.map((t) => String(t).trim()).filter(Boolean) : []),
        ...tagFromType,
      ]),
    ].slice(0, 10);
    const item = {
      id,
      question: qText,
      answer: String(answer || "").trim() || "(No answer text)",
      tags: mergedTags.length ? mergedTags : ["General"],
      sourceDocumentId: sourceDocumentId || null,
      createdAt: new Date().toISOString(),
    };
    qas.push(item);
    newItems.push(item);
    added += 1;
  });
  if (added > 0) {
    saveContentHubQAs(qas);
    enqueueContentHubSync(`save ${added} extracted Q&A(s)`, () => pushQaItemsToServer(newItems));
  }
  return added;
}

/** Remove prior hub rows for this source doc, then append the new list (keeps Content Hub in sync after AI re-split). */
export function replaceExtractedQAsInContentHub(sourceDocumentId, extractedQAs, documentTypeId, documentTypeToTags) {
  const without = getContentHubQAs().filter((q) => q.sourceDocumentId !== sourceDocumentId);
  saveContentHubQAs(without);
  // Queue the server-side delete first so the new rows are pushed after the old ones are gone.
  enqueueContentHubSync("replace source Q&As", () => deleteQaItemsForSourceOnServer(sourceDocumentId));
  return appendExtractedQAs(extractedQAs, documentTypeId, sourceDocumentId, documentTypeToTags);
}

/**
 * Rank Content Hub Q&As for a workspace requirement and format as AI library context.
 * @param {string} requirementText
 * @param {{ limit?: number }} [opts]
 */
export function buildQaLibraryContextForRequirement(requirementText, opts = {}) {
  const limit = Math.max(3, Math.min(Number(opts.limit) || 12, 25));
  const qas = getContentHubQAs();
  if (!qas.length) return "";
  const tokens = String(requirementText || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3);
  const uniqueTokens = [...new Set(tokens)].slice(0, 40);

  const scored = qas
    .map((qa) => {
      const hay = `${qa.question || ""} ${qa.answer || ""} ${(qa.tags || []).join(" ")}`.toLowerCase();
      let score = 0;
      for (const tok of uniqueTokens) {
        if (hay.includes(tok)) score += 1;
      }
      // Prefer tagged Q&A / Past Performance / Technical for RFP work
      const tags = (qa.tags || []).map((t) => String(t).toLowerCase());
      if (tags.some((t) => t.includes("q&a") || t.includes("clarification"))) score += 1.5;
      if (tags.some((t) => t.includes("past performance") || t.includes("technical"))) score += 0.5;
      return { qa, score };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score);

  const picked = (scored.length ? scored : qas.map((qa) => ({ qa, score: 0 }))).slice(0, limit);

  return picked
    .map(({ qa }, i) => {
      const tags = (qa.tags || []).length ? ` [${(qa.tags || []).join(", ")}]` : "";
      return `Q${i + 1}${tags}: ${qa.question}\nA${i + 1}: ${qa.answer}`;
    })
    .join("\n\n")
    .slice(0, 50000);
}

/** Pull trial workspace + content hub from backend into scoped localStorage. */
export async function hydrateWorkspaceFromBackend() {
  if (!canUseTrialFeatures()) return;
  const scope = scopedStorageKey(KEYS.FOLDERS);
  await flushContentHubSync();
  if (scope !== scopedStorageKey(KEYS.FOLDERS)) return;
  // Strict reads: a failed request must leave the local copy alone, never blank it.
  const [ws, hubList] = await Promise.all([
    fetchTrialFeature("workspace")
      .then((res) => res?.data ?? { folders: [], documents: [] }) // never saved yet = empty
      .catch(() => null), // null = server unreachable; keep local folders and documents
    fetchQaLibraryFromServer().catch(() => null), // null = server unreachable; keep local Q&As
  ]);
  if (scope !== scopedStorageKey(KEYS.FOLDERS)) return;
  if (Array.isArray(ws?.folders)) {
    localStorage.setItem(scopedStorageKey(KEYS.FOLDERS), JSON.stringify(ws.folders));
  }
  if (Array.isArray(ws?.documents)) {
    // The feature API deliberately omits original uploads. Recover local-only bytes
    // only for documents the server actually returned to this account, never old rows.
    const currentDocs = getDocuments();
    const originals = new Map(currentDocs.map(d => [d.id, d]));
    const tenantId = getTrialTenantId();
    if (tenantId && /^[a-zA-Z0-9_-]+$/.test(tenantId)) {
      try {
        const legacy = JSON.parse(localStorage.getItem(`juno_tenant_${tenantId}__${KEYS.DOCUMENTS}`) || "[]");
        for (const d of legacy) if (!originals.get(d.id)?.fileDataUrl && d.fileDataUrl) originals.set(d.id, d);
      } catch { /* malformed legacy rows are never authoritative */ }
    }
    const documents = ws.documents.map(d => {
      const local = originals.get(d.id);
      return local?.fileDataUrl && local.name === d.name && local.uploadedAt === d.uploadedAt
        ? { ...d, fileDataUrl: local.fileDataUrl, fileByteLength: local.fileByteLength } : d;
    });
    try { localStorage.setItem(scopedStorageKey(KEYS.DOCUMENTS), JSON.stringify(documents)); }
    catch {
      // The old key may still occupy storage; retain bytes in this session's cache.
      documents.filter(d => d.fileDataUrl).forEach(d => stashWorkspaceFileBytes(d.id, { ...d, dataUrl: d.fileDataUrl }));
      localStorage.setItem(scopedStorageKey(KEYS.DOCUMENTS), JSON.stringify(ws.documents));
    }
  }
  if (Array.isArray(hubList)) {
    localStorage.setItem(scopedStorageKey(KEYS.CONTENT_HUB_QA), JSON.stringify(hubList));
    notifyContentHubChanged();
  }
}

/** Trial: load Content Hub Q&A library from backend. Keeps the local copy if the server can't be reached. */
export async function hydrateContentHubFromBackend() {
  if (!canUseTrialFeatures()) return getContentHubQAs();
  const scope = scopedStorageKey(KEYS.CONTENT_HUB_QA);
  await flushContentHubSync();
  if (scope !== scopedStorageKey(KEYS.CONTENT_HUB_QA)) return [];
  try {
    const list = await fetchQaLibraryFromServer();
    localStorage.setItem(scopedStorageKey(KEYS.CONTENT_HUB_QA), JSON.stringify(list));
    notifyContentHubChanged();
  } catch (err) {
    console.warn("[content-hub] load failed; keeping local copy:", errorDetailOf(err));
    notifyContentHubSyncError(
      "Content Hub could not load from the server, so the list shown may be out of date. Reconnect and reopen Content Hub.",
    );
  }
  return getContentHubQAs();
}

// ——— RFP Response document sections (for auto-generate) ———
export function getResponseSections() {
  return load(KEYS.RESPONSE_SECTIONS);
}

export function saveResponseSections(sections) {
  save(KEYS.RESPONSE_SECTIONS, sections);
}

export function setResponseSectionContent(sectionId, content) {
  const sections = getResponseSections();
  const index = sections.findIndex((s) => s.id === sectionId);
  if (index >= 0) {
    sections[index] = { ...sections[index], content };
  } else {
    sections.push({ id: sectionId, title: sectionId, content });
  }
  saveResponseSections(sections);
}

/** Idempotent seed: Workspace folder + docs + Content Hub Q&As for Marln/JUNO capability boilerplate.
 *  Demo only — skipped for trial tenants (blank slate). */
export function ensureBoilerplateLibrary() {
  if (isTrialMode()) return;

  const folders = getFolders();
  if (!folders.some((f) => f.id === BOILERPLATE_FOLDER_ID)) {
    folders.unshift({
      id: BOILERPLATE_FOLDER_ID,
      name: BOILERPLATE_FOLDER_NAME,
      parentId: null,
      createdAt: "2026-09-13T08:00:00.000Z",
      seeded: true,
    });
    saveFolders(folders);
  }

  const docs = getDocuments();
  let docsChanged = false;
  for (const pack of BOILERPLATE_PACK) {
    const docId = `doc_${pack.id}`;
    if (docs.some((d) => d.id === docId)) continue;
    docs.push({
      id: docId,
      folderId: BOILERPLATE_FOLDER_ID,
      name: `${pack.fileBase}.docx`,
      fileType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      documentTypeId: pack.documentTypeId,
      uploadedAt: pack.uploadedAt,
      extractedFacts: [],
      extractedQAs: packToExtractedQAs(pack),
      rawText: packToPlainText(pack),
      seeded: true,
    });
    docsChanged = true;
  }
  if (docsChanged) saveDocuments(docs);

  const qas = getContentHubQAs();
  let qaChanged = false;
  for (const row of BOILERPLATE_QAS) {
    if (qas.some((q) => q.id === row.id)) continue;
    qas.push({
      id: row.id,
      question: row.question,
      answer: row.answer,
      tags: [...row.tags],
      sourceDocumentId: `doc_${BOILERPLATE_PACK[0].id}`,
      createdAt: "2026-09-13T08:00:00.000Z",
    });
    qaChanged = true;
  }
  if (qaChanged) saveContentHubQAs(qas);
}

