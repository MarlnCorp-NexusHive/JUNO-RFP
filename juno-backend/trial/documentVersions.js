import crypto from "crypto";
import fs from "fs";
import path from "path";
import multer from "multer";
import { Router } from "express";
import { requireTrialAuth } from "./authMiddleware.js";
import { getTenantFeature, putTenantFeature } from "./featureStore.js";
import { getTrialDataPath } from "./tenantStore.js";

export const MAX_VERSIONS_PER_DOC = 5;
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB per file

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES },
});

function getUploadsRoot() {
  return path.join(path.dirname(getTrialDataPath()), "doc-versions");
}

function safeSegment(value, fallback = "item") {
  const cleaned = String(value || "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
  return cleaned || fallback;
}

function tenantUploadsDir(tenantId) {
  return path.join(getUploadsRoot(), safeSegment(tenantId, "tenant"));
}

function resolveVersionPath(tenantId, storageFile) {
  const base = path.resolve(tenantUploadsDir(tenantId));
  const full = path.resolve(base, String(storageFile || ""));
  if (!full.startsWith(base + path.sep) && full !== base) {
    throw new Error("Invalid storage path");
  }
  return full;
}

function removeStoredFileQuietly(tenantId, storageFile) {
  if (!storageFile) return;
  try {
    const p = resolveVersionPath(tenantId, storageFile);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch {
    // ignore cleanup errors
  }
}

function removeDocDirQuietly(tenantId, docId) {
  try {
    const dir = path.join(tenantUploadsDir(tenantId), safeSegment(docId, "doc"));
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
}

function writeVersionFile(tenantId, docId, verId, buffer) {
  const rel = path.join(safeSegment(docId, "doc"), `${safeSegment(verId, "ver")}.bin`);
  const full = resolveVersionPath(tenantId, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, buffer);
  return rel;
}

function loadDocs(tenantId) {
  const rec = getTenantFeature(tenantId, "documentVersions");
  const list = Array.isArray(rec?.data?.documents) ? rec.data.documents : [];
  return list;
}

function saveDocs(tenantId, documents, userId) {
  putTenantFeature(tenantId, "documentVersions", { documents }, userId);
}

function toPublicVersion(v) {
  return {
    id: v.id,
    version: v.version,
    fileName: v.fileName,
    mimeType: v.mimeType,
    size: v.size,
    sha256: v.sha256,
    note: v.note || "",
    uploadedBy: v.uploadedBy || { name: "Team member", email: "" },
    uploadedAt: v.uploadedAt,
    restoredFrom: v.restoredFrom ?? null,
  };
}

function toPublicDoc(d) {
  return {
    id: d.id,
    projectId: d.projectId || "general",
    name: d.name,
    category: d.category || "Proposal",
    nextVersion: d.nextVersion || (d.versions?.[0]?.version || 0) + 1,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    versions: (d.versions || []).map(toPublicVersion),
  };
}

function pruneExcessVersions(tenantId, doc) {
  if (!Array.isArray(doc.versions) || doc.versions.length <= MAX_VERSIONS_PER_DOC) {
    return [];
  }
  const kept = doc.versions.slice(0, MAX_VERSIONS_PER_DOC);
  const pruned = doc.versions.slice(MAX_VERSIONS_PER_DOC);
  for (const old of pruned) {
    removeStoredFileQuietly(tenantId, old.storageFile);
  }
  doc.versions = kept;
  return pruned.map((p) => p.version);
}

function actorFromReq(req) {
  return {
    id: req.trialUser?.id || "",
    name: req.trialUser?.name || req.trialUser?.email || "Team member",
    email: req.trialUser?.email || "",
  };
}

function handleMulterError(err, req, res, next) {
  if (!err) return next();
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({
      error: `File exceeds the ${Math.round(MAX_FILE_BYTES / (1024 * 1024))} MB limit.`,
      code: "file_too_large",
    });
  }
  return res.status(400).json({ error: err.message || "File upload failed" });
}

export const documentVersionsRouter = Router();
documentVersionsRouter.use(requireTrialAuth);

/** List documents for the tenant (optionally filtered by ?projectId=...). */
documentVersionsRouter.get("/", (req, res) => {
  const projectId = req.query.projectId ? String(req.query.projectId).trim() : "";
  const docs = loadDocs(req.trialTenant.id);
  const filtered = projectId ? docs.filter((d) => String(d.projectId || "general") === projectId) : docs;
  const sorted = [...filtered].sort((a, b) =>
    String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")),
  );
  return res.json({
    maxVersions: MAX_VERSIONS_PER_DOC,
    documents: sorted.map(toPublicDoc),
  });
});

/** Create a new document with v1. */
documentVersionsRouter.post("/", upload.single("file"), handleMulterError, (req, res) => {
  if (!req.file || !req.file.buffer) {
    return res.status(400).json({ error: "A file is required." });
  }
  const tenantId = req.trialTenant.id;
  const projectId = String(req.body?.projectId || "general").trim() || "general";
  const originalName = req.file.originalname || "document";
  const name =
    String(req.body?.name || "").trim() ||
    originalName.replace(/\.[^.]+$/, "") ||
    "Untitled document";
  const category = String(req.body?.category || "Proposal").trim() || "Proposal";
  const note = String(req.body?.note || "").trim().slice(0, 400);

  const now = new Date().toISOString();
  const docId = `doc_${crypto.randomBytes(6).toString("hex")}`;
  const verId = `ver_${crypto.randomBytes(6).toString("hex")}`;
  const sha256 = crypto.createHash("sha256").update(req.file.buffer).digest("hex");
  const storageFile = writeVersionFile(tenantId, docId, verId, req.file.buffer);

  const doc = {
    id: docId,
    projectId,
    name,
    category,
    nextVersion: 2,
    createdAt: now,
    updatedAt: now,
    versions: [
      {
        id: verId,
        version: 1,
        fileName: originalName,
        mimeType: req.file.mimetype || "application/octet-stream",
        size: req.file.size || req.file.buffer.length,
        sha256,
        note: note || "Initial upload",
        uploadedBy: actorFromReq(req),
        uploadedAt: now,
        restoredFrom: null,
        storageFile,
      },
    ],
  };

  const docs = loadDocs(tenantId);
  docs.unshift(doc);
  saveDocs(tenantId, docs, req.trialUser.id);

  return res.status(201).json({
    maxVersions: MAX_VERSIONS_PER_DOC,
    document: toPublicDoc(doc),
  });
});

/** Upload a new version for an existing document (auto-prunes past 5). */
documentVersionsRouter.post(
  "/:docId/versions",
  upload.single("file"),
  handleMulterError,
  (req, res) => {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: "A file is required." });
    }
    const tenantId = req.trialTenant.id;
    const docs = loadDocs(tenantId);
    const doc = docs.find((d) => d.id === req.params.docId);
    if (!doc) {
      return res.status(404).json({ error: "Document not found." });
    }

    const sha256 = crypto.createHash("sha256").update(req.file.buffer).digest("hex");
    const force = String(req.body?.force || "").toLowerCase() === "true";
    const latest = doc.versions?.[0];
    if (latest && latest.sha256 === sha256 && !force) {
      return res.status(409).json({
        code: "duplicate_version",
        error: `This file is identical to the latest version (v${latest.version}).`,
        latestVersion: latest.version,
      });
    }

    const now = new Date().toISOString();
    const versionNum = Number(doc.nextVersion) || (latest ? latest.version + 1 : 1);
    const verId = `ver_${crypto.randomBytes(6).toString("hex")}`;
    const storageFile = writeVersionFile(tenantId, doc.id, verId, req.file.buffer);
    const note = String(req.body?.note || "").trim().slice(0, 400);

    doc.versions = [
      {
        id: verId,
        version: versionNum,
        fileName: req.file.originalname || latest?.fileName || "document",
        mimeType: req.file.mimetype || "application/octet-stream",
        size: req.file.size || req.file.buffer.length,
        sha256,
        note,
        uploadedBy: actorFromReq(req),
        uploadedAt: now,
        restoredFrom: null,
        storageFile,
      },
      ...(doc.versions || []),
    ];
    doc.nextVersion = versionNum + 1;
    doc.updatedAt = now;

    const prunedVersions = pruneExcessVersions(tenantId, doc);
    saveDocs(tenantId, docs, req.trialUser.id);

    return res.status(201).json({
      maxVersions: MAX_VERSIONS_PER_DOC,
      prunedVersions,
      document: toPublicDoc(doc),
    });
  },
);

/** Restore an older version by creating a new v(N+1) copy of it. */
documentVersionsRouter.post("/:docId/versions/:versionId/restore", (req, res) => {
  const tenantId = req.trialTenant.id;
  const docs = loadDocs(tenantId);
  const doc = docs.find((d) => d.id === req.params.docId);
  if (!doc) return res.status(404).json({ error: "Document not found." });

  const source = (doc.versions || []).find((v) => v.id === req.params.versionId);
  if (!source) return res.status(404).json({ error: "Version not found." });

  let buffer;
  try {
    const srcPath = resolveVersionPath(tenantId, source.storageFile);
    buffer = fs.readFileSync(srcPath);
  } catch {
    return res.status(404).json({ error: "Stored file for this version is no longer available." });
  }

  const now = new Date().toISOString();
  const latest = doc.versions?.[0];
  const versionNum = Number(doc.nextVersion) || (latest ? latest.version + 1 : 1);
  const verId = `ver_${crypto.randomBytes(6).toString("hex")}`;
  const storageFile = writeVersionFile(tenantId, doc.id, verId, buffer);
  const customNote = String(req.body?.note || "").trim().slice(0, 400);

  doc.versions = [
    {
      id: verId,
      version: versionNum,
      fileName: source.fileName,
      mimeType: source.mimeType,
      size: buffer.length,
      sha256: source.sha256,
      note: customNote || `Restored from v${source.version}`,
      uploadedBy: actorFromReq(req),
      uploadedAt: now,
      restoredFrom: source.version,
      storageFile,
    },
    ...(doc.versions || []),
  ];
  doc.nextVersion = versionNum + 1;
  doc.updatedAt = now;

  const prunedVersions = pruneExcessVersions(tenantId, doc);
  saveDocs(tenantId, docs, req.trialUser.id);

  return res.status(201).json({
    maxVersions: MAX_VERSIONS_PER_DOC,
    prunedVersions,
    document: toPublicDoc(doc),
  });
});

/** Download a specific version's file. */
documentVersionsRouter.get("/:docId/versions/:versionId/download", (req, res) => {
  const tenantId = req.trialTenant.id;
  const docs = loadDocs(tenantId);
  const doc = docs.find((d) => d.id === req.params.docId);
  if (!doc) return res.status(404).json({ error: "Document not found." });

  const ver = (doc.versions || []).find((v) => v.id === req.params.versionId);
  if (!ver) return res.status(404).json({ error: "Version not found." });

  let fullPath;
  try {
    fullPath = resolveVersionPath(tenantId, ver.storageFile);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: "File not found on disk." });
    }
  } catch {
    return res.status(400).json({ error: "Invalid file path." });
  }

  const downloadName = String(ver.fileName || `document-v${ver.version}`).replace(/["\r\n]/g, "_");
  res.setHeader("Content-Type", ver.mimeType || "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename="${downloadName}"`);
  return fs.createReadStream(fullPath).pipe(res);
});

/** Delete a single version (removes the document if it was the last version). */
documentVersionsRouter.delete("/:docId/versions/:versionId", (req, res) => {
  const tenantId = req.trialTenant.id;
  const docs = loadDocs(tenantId);
  const idx = docs.findIndex((d) => d.id === req.params.docId);
  if (idx === -1) return res.status(404).json({ error: "Document not found." });

  const doc = docs[idx];
  const verIdx = (doc.versions || []).findIndex((v) => v.id === req.params.versionId);
  if (verIdx === -1) return res.status(404).json({ error: "Version not found." });

  const [removed] = doc.versions.splice(verIdx, 1);
  removeStoredFileQuietly(tenantId, removed.storageFile);

  if (doc.versions.length === 0) {
    docs.splice(idx, 1);
    removeDocDirQuietly(tenantId, doc.id);
    saveDocs(tenantId, docs, req.trialUser.id);
    return res.json({ deletedDocument: true, document: null });
  }

  doc.updatedAt = new Date().toISOString();
  saveDocs(tenantId, docs, req.trialUser.id);
  return res.json({ deletedDocument: false, document: toPublicDoc(doc) });
});

/** Delete an entire document and all its stored versions. */
documentVersionsRouter.delete("/:docId", (req, res) => {
  const tenantId = req.trialTenant.id;
  const docs = loadDocs(tenantId);
  const idx = docs.findIndex((d) => d.id === req.params.docId);
  if (idx === -1) return res.status(404).json({ error: "Document not found." });

  const [removed] = docs.splice(idx, 1);
  removeDocDirQuietly(tenantId, removed.id);
  saveDocs(tenantId, docs, req.trialUser.id);
  return res.json({ ok: true, id: removed.id });
});
