import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  FiAlertTriangle,
  FiChevronDown,
  FiChevronUp,
  FiClock,
  FiDownload,
  FiFileText,
  FiRotateCcw,
  FiTrash2,
  FiUpload,
  FiX,
} from "react-icons/fi";
import { useLocalization } from "../../../hooks/useLocalization.jsx";
import {
  GRANARY_BTN_PRIMARY,
  GRANARY_BTN_SECONDARY,
  GRANARY_CARD,
  GRANARY_CARD_SOFT,
  GRANARY_INPUT,
} from "../../../styles/granarySurfaces.js";
import {
  DOC_CATEGORIES,
  MAX_VERSIONS_PER_DOC,
  buildDemoDocumentsForProject,
  createDocumentWithFile,
  deleteDocument,
  deleteDocumentVersion,
  downloadDocumentVersion,
  formatBytes,
  hashFileSha256,
  listProjectDocuments,
  restoreDocumentVersion,
  uploadNewDocumentVersion,
} from "../services/documentVersionsApi.js";

function formatTimestamp(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function ProjectDocumentsTab({ project, demoMode }) {
  const { isArabic, isRTLMode } = useLocalization();
  const isAr = Boolean(isArabic || isRTLMode);
  const projectId = project?.id || "general";
  const projectName = project?.name || (isAr ? "المشروع" : "Project");

  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [expandedDocIds, setExpandedDocIds] = useState(() => new Set());

  // New document upload form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("Proposal");
  const [newNote, setNewNote] = useState("");
  const [newFile, setNewFile] = useState(null);
  const [submittingNew, setSubmittingNew] = useState(false);
  const newFileInputRef = useRef(null);

  // Upload new version inline form (keyed by docId)
  const [uploadingForDocId, setUploadingForDocId] = useState(null);
  const [verFile, setVerFile] = useState(null);
  const [verNote, setVerNote] = useState("");
  const [submittingVer, setSubmittingVer] = useState(false);
  const [duplicatePrompt, setDuplicatePrompt] = useState(null); // { docId, file, note, latestVersion }

  const demoBlobMapRef = useRef(new Map());

  const loadDocuments = useCallback(async () => {
    setError("");
    if (demoMode) {
      const sample = buildDemoDocumentsForProject(projectId, projectName);
      setDocs(sample);
      if (sample[0]) {
        setExpandedDocIds(new Set([sample[0].id]));
      }
      return;
    }
    setLoading(true);
    try {
      const list = await listProjectDocuments(projectId);
      setDocs(list);
    } catch (err) {
      setError(err?.response?.data?.error || "Could not load project documents.");
    } finally {
      setLoading(false);
    }
  }, [demoMode, projectId, projectName]);

  useEffect(() => {
    loadDocuments();
    setShowNewForm(false);
    setUploadingForDocId(null);
    setDuplicatePrompt(null);
    setNotice("");
  }, [loadDocuments]);

  const toggleExpand = (docId) => {
    setExpandedDocIds((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  };

  const handleCreateDocument = async (e) => {
    e.preventDefault();
    if (!newFile) {
      setError("Please choose a file to upload.");
      return;
    }
    setError("");
    setNotice("");
    setSubmittingNew(true);
    try {
      const title =
        newName.trim() || newFile.name.replace(/\.[^.]+$/, "") || "Untitled document";
      if (demoMode) {
        const sha256 = await hashFileSha256(newFile);
        const now = new Date().toISOString();
        const docId = `demo-doc-${Date.now()}`;
        const verId = `demo-ver-${Date.now()}`;
        demoBlobMapRef.current.set(verId, newFile);
        const created = {
          id: docId,
          projectId,
          name: title,
          category: newCategory,
          nextVersion: 2,
          createdAt: now,
          updatedAt: now,
          versions: [
            {
              id: verId,
              version: 1,
              fileName: newFile.name,
              mimeType: newFile.type || "application/octet-stream",
              size: newFile.size,
              sha256,
              note: newNote.trim() || "Initial upload",
              uploadedBy: { name: "Demo Proposal Manager", email: "demo@juno.local" },
              uploadedAt: now,
              restoredFrom: null,
            },
          ],
        };
        setDocs((prev) => [created, ...prev]);
        setExpandedDocIds((prev) => new Set(prev).add(docId));
      } else {
        const res = await createDocumentWithFile({
          projectId,
          name: title,
          category: newCategory,
          note: newNote.trim(),
          file: newFile,
        });
        if (res?.document) {
          setDocs((prev) => [res.document, ...prev]);
          setExpandedDocIds((prev) => new Set(prev).add(res.document.id));
        }
      }
      setNewName("");
      setNewNote("");
      setNewFile(null);
      if (newFileInputRef.current) newFileInputRef.current.value = "";
      setShowNewForm(false);
      setNotice(`Uploaded "${title}" as v1.`);
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to upload document.");
    } finally {
      setSubmittingNew(false);
    }
  };

  const performVersionUpload = async (docId, file, note, force = false) => {
    setError("");
    setNotice("");
    setDuplicatePrompt(null);
    setSubmittingVer(true);
    try {
      if (demoMode) {
        const sha256 = await hashFileSha256(file);
        const target = docs.find((d) => d.id === docId);
        if (!target) return;
        const latest = target.versions?.[0];
        if (latest && latest.sha256 === sha256 && !force) {
          setDuplicatePrompt({ docId, file, note, latestVersion: latest.version });
          return;
        }
        const now = new Date().toISOString();
        const versionNum = Number(target.nextVersion) || (latest ? latest.version + 1 : 1);
        const verId = `demo-ver-${Date.now()}`;
        demoBlobMapRef.current.set(verId, file);
        const nextVersions = [
          {
            id: verId,
            version: versionNum,
            fileName: file.name,
            mimeType: file.type || "application/octet-stream",
            size: file.size,
            sha256,
            note: note.trim(),
            uploadedBy: { name: "Demo Proposal Manager", email: "demo@juno.local" },
            uploadedAt: now,
            restoredFrom: null,
          },
          ...(target.versions || []),
        ];
        const pruned = nextVersions.slice(MAX_VERSIONS_PER_DOC).map((v) => v.version);
        const kept = nextVersions.slice(0, MAX_VERSIONS_PER_DOC);
        setDocs((prev) =>
          prev.map((d) =>
            d.id === docId
              ? { ...d, nextVersion: versionNum + 1, updatedAt: now, versions: kept }
              : d,
          ),
        );
        setUploadingForDocId(null);
        setVerFile(null);
        setVerNote("");
        setExpandedDocIds((prev) => new Set(prev).add(docId));
        setNotice(
          pruned.length
            ? `Saved v${versionNum}. Pruned older version (${pruned.map((v) => `v${v}`).join(", ")}) to keep the last ${MAX_VERSIONS_PER_DOC}.`
            : `Saved v${versionNum}.`,
        );
        return;
      }

      const res = await uploadNewDocumentVersion({ docId, file, note: note.trim(), force });
      if (res?.document) {
        setDocs((prev) => prev.map((d) => (d.id === docId ? res.document : d)));
        const latestVer = res.document.versions?.[0]?.version;
        const pruned = res.prunedVersions || [];
        setNotice(
          pruned.length
            ? `Saved v${latestVer}. Pruned older version (${pruned.map((v) => `v${v}`).join(", ")}) to keep the last ${MAX_VERSIONS_PER_DOC}.`
            : `Saved v${latestVer}.`,
        );
      }
      setUploadingForDocId(null);
      setVerFile(null);
      setVerNote("");
      setExpandedDocIds((prev) => new Set(prev).add(docId));
    } catch (err) {
      if (err?.response?.status === 409 && err?.response?.data?.code === "duplicate_version") {
        setDuplicatePrompt({
          docId,
          file,
          note,
          latestVersion: err.response.data.latestVersion,
        });
      } else {
        setError(err?.response?.data?.error || "Failed to upload new version.");
      }
    } finally {
      setSubmittingVer(false);
    }
  };

  const handleRestore = async (doc, ver) => {
    setError("");
    setNotice("");
    try {
      if (demoMode) {
        const now = new Date().toISOString();
        const latest = doc.versions?.[0];
        const versionNum = Number(doc.nextVersion) || (latest ? latest.version + 1 : 1);
        const verId = `demo-ver-${Date.now()}`;
        const existingBlob = demoBlobMapRef.current.get(ver.id);
        if (existingBlob) demoBlobMapRef.current.set(verId, existingBlob);
        const nextVersions = [
          {
            ...ver,
            id: verId,
            version: versionNum,
            note: `Restored from v${ver.version}`,
            uploadedBy: { name: "Demo Proposal Manager", email: "demo@juno.local" },
            uploadedAt: now,
            restoredFrom: ver.version,
          },
          ...(doc.versions || []),
        ];
        const pruned = nextVersions.slice(MAX_VERSIONS_PER_DOC).map((v) => v.version);
        const kept = nextVersions.slice(0, MAX_VERSIONS_PER_DOC);
        setDocs((prev) =>
          prev.map((d) =>
            d.id === doc.id
              ? { ...d, nextVersion: versionNum + 1, updatedAt: now, versions: kept }
              : d,
          ),
        );
        setNotice(
          pruned.length
            ? `Restored v${ver.version} as v${versionNum} (pruned ${pruned.map((v) => `v${v}`).join(", ")}).`
            : `Restored v${ver.version} as v${versionNum}.`,
        );
        return;
      }

      const res = await restoreDocumentVersion({ docId: doc.id, versionId: ver.id });
      if (res?.document) {
        setDocs((prev) => prev.map((d) => (d.id === doc.id ? res.document : d)));
        const latestVer = res.document.versions?.[0]?.version;
        const pruned = res.prunedVersions || [];
        setNotice(
          pruned.length
            ? `Restored v${ver.version} as v${latestVer} (pruned ${pruned.map((v) => `v${v}`).join(", ")}).`
            : `Restored v${ver.version} as v${latestVer}.`,
        );
      }
    } catch (err) {
      setError(err?.response?.data?.error || "Could not restore version.");
    }
  };

  const handleDownload = async (doc, ver) => {
    setError("");
    try {
      if (demoMode) {
        const blob =
          demoBlobMapRef.current.get(ver.id) ||
          new Blob(
            [
              ver.demoContent ||
                `${doc.name} (v${ver.version})\nFile: ${ver.fileName}\nNote: ${ver.note || "—"}`,
            ],
            { type: "text/plain;charset=utf-8" },
          );
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = demoBlobMapRef.current.has(ver.id)
          ? ver.fileName
          : `${ver.fileName.replace(/\.[^.]+$/, "")}.txt`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        return;
      }
      await downloadDocumentVersion({
        docId: doc.id,
        versionId: ver.id,
        fileName: ver.fileName,
      });
    } catch (err) {
      setError(err?.response?.data?.error || "Could not download file.");
    }
  };

  const handleDeleteVersion = async (doc, ver) => {
    setError("");
    setNotice("");
    try {
      if (demoMode) {
        const remaining = (doc.versions || []).filter((v) => v.id !== ver.id);
        if (remaining.length === 0) {
          setDocs((prev) => prev.filter((d) => d.id !== doc.id));
        } else {
          setDocs((prev) =>
            prev.map((d) => (d.id === doc.id ? { ...d, versions: remaining } : d)),
          );
        }
        setNotice(`Removed v${ver.version} of "${doc.name}".`);
        return;
      }
      const res = await deleteDocumentVersion({ docId: doc.id, versionId: ver.id });
      if (res?.deletedDocument) {
        setDocs((prev) => prev.filter((d) => d.id !== doc.id));
      } else if (res?.document) {
        setDocs((prev) => prev.map((d) => (d.id === doc.id ? res.document : d)));
      }
      setNotice(`Removed v${ver.version} of "${doc.name}".`);
    } catch (err) {
      setError(err?.response?.data?.error || "Could not delete version.");
    }
  };

  const handleDeleteDocument = async (doc) => {
    setError("");
    setNotice("");
    try {
      if (demoMode) {
        setDocs((prev) => prev.filter((d) => d.id !== doc.id));
        setNotice(`Deleted "${doc.name}".`);
        return;
      }
      await deleteDocument(doc.id);
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
      setNotice(`Deleted "${doc.name}".`);
    } catch (err) {
      setError(err?.response?.data?.error || "Could not delete document.");
    }
  };

  const totalVersions = docs.reduce((sum, d) => sum + (d.versions?.length || 0), 0);

  return (
    <div className="space-y-4">
      {/* Header & Summary */}
      <div className={`${GRANARY_CARD} p-4 flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-2">
            <FiFileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            {isAr ? "التحكم في إصدارات المستندات" : "Document version control"}
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            {isAr ? (
              <>
                {docs.length} مستند · {totalVersions} إصدار محفوظ · يحتفظ بآخر{" "}
                <span className="font-semibold text-gray-700 dark:text-gray-200">
                  {MAX_VERSIONS_PER_DOC} إصدارات
                </span>{" "}
                لكل مستند
                {demoMode ? null : " · محفوظ لكل مؤسسة"}
              </>
            ) : (
              <>
                {docs.length} {docs.length === 1 ? "document" : "documents"} · {totalVersions} saved{" "}
                {totalVersions === 1 ? "version" : "versions"} · Keeps the last{" "}
                <span className="font-semibold text-gray-700 dark:text-gray-200">
                  {MAX_VERSIONS_PER_DOC} versions
                </span>{" "}
                per document
                {demoMode ? null : " · Saved per tenant"}
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowNewForm((v) => !v);
            setError("");
          }}
          className={`${GRANARY_BTN_PRIMARY} inline-flex items-center gap-1.5 text-xs`}
        >
          <FiUpload className="w-3.5 h-3.5" />
          {isAr ? "رفع مستند" : "Upload document"}
        </button>
      </div>

      {/* Feedback banners */}
      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss error">
            <FiX className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice">
            <FiX className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {duplicatePrompt && (
        <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <FiAlertTriangle className="w-4 h-4 shrink-0" />
            {isAr
              ? `هذا الملف مطابق لآخر إصدار (v${duplicatePrompt.latestVersion}). هل تريد رفعه على أي حال؟`
              : `This file is identical to the latest version (v${duplicatePrompt.latestVersion}). Upload anyway?`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                performVersionUpload(
                  duplicatePrompt.docId,
                  duplicatePrompt.file,
                  duplicatePrompt.note,
                  true,
                )
              }
              className="px-2.5 py-1 rounded bg-amber-600 text-white font-medium hover:bg-amber-700"
            >
              {isAr ? "رفع على أي حال" : "Upload anyway"}
            </button>
            <button
              type="button"
              onClick={() => setDuplicatePrompt(null)}
              className="px-2 py-1 rounded border border-amber-400/60 hover:bg-amber-100 dark:hover:bg-amber-900/40"
            >
              {isAr ? "إلغاء" : "Cancel"}
            </button>
          </div>
        </div>
      )}

      {/* New document upload form */}
      {showNewForm && (
        <form onSubmit={handleCreateDocument} className={`${GRANARY_CARD} p-4 space-y-3`}>
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-700 dark:text-gray-200">
              {isAr ? "رفع مستند جديد (v1)" : "Upload new document (v1)"}
            </h4>
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
              aria-label={isAr ? "إغلاق نموذج الرفع" : "Close upload form"}
            >
              <FiX className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-300 mb-1">
                {isAr ? "عنوان المستند" : "Document title"}
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={isAr ? "مثال: السرد الفني للمقترح" : "e.g. Technical Proposal Narrative"}
                className={GRANARY_INPUT}
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-300 mb-1">
                {isAr ? "الفئة" : "Category"}
              </label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className={GRANARY_INPUT}
              >
                {DOC_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-300 mb-1">
                {isAr ? "الملف (بحد أقصى 20 ميجابايت)" : "File (max 20 MB)"}
              </label>
              <input
                ref={newFileInputRef}
                type="file"
                onChange={(e) => setNewFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-gray-700 dark:text-gray-200 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-emerald-50 file:text-emerald-700 dark:file:bg-emerald-950/60 dark:file:text-emerald-300"
                required
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-300 mb-1">
              {isAr ? "ملاحظة الإصدار (اختياري)" : "Version note (optional)"}
            </label>
            <input
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder={isAr ? "مثال: المخطط الأولي ومصفوفة الامتثال" : "e.g. Initial outline and compliance matrix"}
              className={GRANARY_INPUT}
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className={`${GRANARY_BTN_SECONDARY} text-xs`}
            >
              {isAr ? "إلغاء" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={submittingNew || !newFile}
              className={`${GRANARY_BTN_PRIMARY} text-xs disabled:opacity-50`}
            >
              {submittingNew ? (isAr ? "جارٍ الرفع…" : "Uploading…") : isAr ? "حفظ v1" : "Save v1"}
            </button>
          </div>
        </form>
      )}

      {/* Document list */}
      {loading ? (
        <div className={`${GRANARY_CARD} p-8 text-center text-xs text-gray-500 dark:text-gray-400`}>
          {isAr ? "جارٍ تحميل مستندات المشروع…" : "Loading project documents…"}
        </div>
      ) : docs.length === 0 ? (
        <div className={`${GRANARY_CARD} p-8 text-center space-y-2`}>
          <FiFileText className="w-7 h-7 mx-auto text-gray-400" />
          <p className="text-sm font-medium text-gray-800 dark:text-gray-100">
            {isAr ? "لم يتم رفع أي مستندات بعد" : "No documents uploaded yet"}
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400 max-w-md mx-auto">
            {isAr
              ? `ارفع مسودة مقترح أو ملف ميزانية أو تعديل طلب مقترح. يتتبع JUNO سجل الإصدارات تلقائياً ويحتفظ بآخر ${MAX_VERSIONS_PER_DOC} إصدارات لكل مستند.`
              : `Upload a proposal draft, budget workbook, or RFP amendment. JUNO automatically tracks version history and keeps the last ${MAX_VERSIONS_PER_DOC} versions for each document.`}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {docs.map((doc) => {
            const latest = doc.versions?.[0];
            const isExpanded = expandedDocIds.has(doc.id);
            const isUploadingThis = uploadingForDocId === doc.id;
            return (
              <div key={doc.id} className={`${GRANARY_CARD} overflow-hidden`}>
                <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                        {doc.name}
                      </h4>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300">
                        {doc.category}
                      </span>
                      {latest && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
                          v{latest.version} · {isAr ? "الأحدث" : "Latest"}
                        </span>
                      )}
                    </div>
                    {latest && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 truncate">
                        {latest.fileName} · {formatBytes(latest.size)} · {isAr ? "حُدّث" : "Updated"}{" "}
                        {formatTimestamp(latest.uploadedAt)} {isAr ? "بواسطة" : "by"}{" "}
                        {latest.uploadedBy?.name || (isAr ? "عضو الفريق" : "Team member")}
                      </p>
                    )}
                    {latest?.note && (
                      <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5 italic">
                        “{latest.note}”
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setUploadingForDocId(isUploadingThis ? null : doc.id);
                        setVerFile(null);
                        setVerNote("");
                        setDuplicatePrompt(null);
                      }}
                      className={`${GRANARY_BTN_SECONDARY} inline-flex items-center gap-1 text-xs`}
                    >
                      <FiUpload className="w-3.5 h-3.5" />
                      {isAr ? "إصدار جديد" : "New version"}
                    </button>
                    {latest && (
                      <button
                        type="button"
                        onClick={() => handleDownload(doc, latest)}
                        className={`${GRANARY_BTN_SECONDARY} inline-flex items-center gap-1 text-xs`}
                        title={isAr ? "تنزيل أحدث إصدار" : "Download latest version"}
                      >
                        <FiDownload className="w-3.5 h-3.5" />
                        {isAr ? "تنزيل" : "Download"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleExpand(doc.id)}
                      className={`${GRANARY_BTN_SECONDARY} inline-flex items-center gap-1 text-xs`}
                    >
                      <FiClock className="w-3.5 h-3.5" />
                      {isAr ? "السجل" : "History"} ({doc.versions?.length || 0}/{MAX_VERSIONS_PER_DOC})
                      {isExpanded ? (
                        <FiChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <FiChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteDocument(doc)}
                      className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                      title="Delete document and all versions"
                      aria-label={`Delete ${doc.name}`}
                    >
                      <FiTrash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Upload new version inline form */}
                {isUploadingThis && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (verFile) performVersionUpload(doc.id, verFile, verNote, false);
                    }}
                    className={`${GRANARY_CARD_SOFT} mx-4 mb-4 p-3 rounded-lg space-y-2.5 border border-emerald-200/70 dark:border-emerald-900/60`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-gray-800 dark:text-gray-100">
                        Upload v{doc.nextVersion || (latest?.version || 0) + 1} for “{doc.name}”
                      </span>
                      {(doc.versions?.length || 0) >= MAX_VERSIONS_PER_DOC && (
                        <span className="text-[11px] text-amber-700 dark:text-amber-300">
                          Oldest version (v{doc.versions[doc.versions.length - 1]?.version}) will be
                          pruned
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <input
                        type="file"
                        onChange={(e) => setVerFile(e.target.files?.[0] || null)}
                        className="block w-full text-xs text-gray-700 dark:text-gray-200 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-emerald-50 file:text-emerald-700 dark:file:bg-emerald-950/60 dark:file:text-emerald-300"
                        required
                      />
                      <input
                        type="text"
                        value={verNote}
                        onChange={(e) => setVerNote(e.target.value)}
                        placeholder="What changed in this version?"
                        className={GRANARY_INPUT}
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setUploadingForDocId(null)}
                        className={`${GRANARY_BTN_SECONDARY} text-xs`}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submittingVer || !verFile}
                        className={`${GRANARY_BTN_PRIMARY} text-xs disabled:opacity-50`}
                      >
                        {submittingVer
                          ? "Uploading…"
                          : `Save v${doc.nextVersion || (latest?.version || 0) + 1}`}
                      </button>
                    </div>
                  </form>
                )}

                {/* Version history list */}
                {isExpanded && (
                  <div className="border-t border-gray-200/80 dark:border-gray-800 divide-y divide-gray-100 dark:divide-gray-800/80">
                    {(doc.versions || []).map((ver, idx) => {
                      const isLatest = idx === 0;
                      return (
                        <div
                          key={ver.id}
                          className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-gray-50/70 dark:hover:bg-gray-800/30"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold ${
                                  isLatest
                                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                                    : "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300"
                                }`}
                              >
                                v{ver.version}
                              </span>
                              <span className="font-medium text-gray-900 dark:text-gray-100 truncate">
                                {ver.fileName}
                              </span>
                              <span className="text-gray-400">·</span>
                              <span className="text-gray-500 dark:text-gray-400">
                                {formatBytes(ver.size)}
                              </span>
                              {ver.restoredFrom != null && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-medium">
                                  Restored from v{ver.restoredFrom}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                              {ver.uploadedBy?.name || "Team member"} ·{" "}
                              {formatTimestamp(ver.uploadedAt)}
                              {ver.note ? ` · ${ver.note}` : ""}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleDownload(doc, ver)}
                              className="px-2 py-1 rounded border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 inline-flex items-center gap-1"
                            >
                              <FiDownload className="w-3 h-3" />
                              {isAr ? "تنزيل" : "Download"}
                            </button>
                            {!isLatest && (
                              <button
                                type="button"
                                onClick={() => handleRestore(doc, ver)}
                                className="px-2 py-1 rounded border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 inline-flex items-center gap-1"
                                title={
                                  isAr
                                    ? `استعادة v${ver.version} كـ v${doc.nextVersion}`
                                    : `Restore v${ver.version} as v${doc.nextVersion}`
                                }
                              >
                                <FiRotateCcw className="w-3 h-3" />
                                {isAr ? "استعادة" : "Restore"}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteVersion(doc, ver)}
                              className="p-1.5 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                              title={`Delete v${ver.version}`}
                              aria-label={`Delete version ${ver.version}`}
                            >
                              <FiTrash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
