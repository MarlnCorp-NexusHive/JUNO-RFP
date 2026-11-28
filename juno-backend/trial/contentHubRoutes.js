import { Router } from "express";
import { requireTrialAuth } from "./authMiddleware.js";
import { getTenantFeature, putTenantFeature } from "./featureStore.js";

/**
 * Content Hub Q&A library — per-item trial API.
 *
 * Each request reads the tenant's latest library, changes ONLY the item it names,
 * and saves. Node runs these handlers synchronously, so concurrent requests from
 * different users cannot overwrite each other's additions (no whole-list PUT race).
 *
 * Storage is the same record as GET/PUT /trial/features/contentHub, so existing
 * hydrate paths keep working.
 */

const MAX_QAS = 5000;
const MAX_QUESTION = 2000;
const MAX_ANSWER = 20000;
const MAX_TAGS = 10;
const MAX_TAG_LEN = 60;
const MAX_BULK = 500;
const ID_RE = /^[A-Za-z0-9_.:-]{1,120}$/;

function readLibrary(tenantId) {
  const rec = getTenantFeature(tenantId, "contentHub");
  const list = Array.isArray(rec?.data?.qaLibrary) ? rec.data.qaLibrary : [];
  return list;
}

function writeLibrary(tenantId, qaLibrary) {
  putTenantFeature(tenantId, "contentHub", { qaLibrary });
}

function cleanTags(tags) {
  if (!Array.isArray(tags)) return [];
  return [
    ...new Set(
      tags
        .map((t) => String(t || "").trim().slice(0, MAX_TAG_LEN))
        .filter(Boolean),
    ),
  ].slice(0, MAX_TAGS);
}

/** Validate and normalize a full Q&A item (used for create/upsert). */
function normalizeIncoming(raw) {
  const id = String(raw?.id || "").trim();
  if (!ID_RE.test(id)) {
    const err = new Error("Each Q&A needs a valid id.");
    err.status = 400;
    throw err;
  }
  const question = String(raw?.question ?? "").trim().slice(0, MAX_QUESTION);
  const answer = String(raw?.answer ?? "").trim().slice(0, MAX_ANSWER);
  if (!question) {
    const err = new Error("Question text is required.");
    err.status = 400;
    throw err;
  }
  return {
    id,
    question,
    answer: answer || "(No answer text)",
    tags: cleanTags(raw?.tags),
    sourceDocumentId: raw?.sourceDocumentId ? String(raw.sourceDocumentId).slice(0, 200) : null,
    workspaceResponseKey: raw?.workspaceResponseKey
      ? String(raw.workspaceResponseKey).slice(0, 200)
      : null,
  };
}

/** Upsert by id: create when new, merge when it already exists. Returns the saved item. */
function upsertInto(list, incoming, now) {
  const idx = list.findIndex((q) => q.id === incoming.id);
  if (idx >= 0) {
    const prev = list[idx];
    const merged = {
      ...prev,
      ...incoming,
      tags: incoming.tags.length ? incoming.tags : prev.tags || [],
      sourceDocumentId: incoming.sourceDocumentId || prev.sourceDocumentId || null,
      workspaceResponseKey: incoming.workspaceResponseKey || prev.workspaceResponseKey || null,
      createdAt: prev.createdAt || now,
      updatedAt: now,
    };
    list[idx] = merged;
    return { item: merged, created: false };
  }
  const created = { ...incoming, createdAt: now, updatedAt: now };
  list.push(created);
  return { item: created, created: true };
}

function sendError(res, err) {
  const status = err.status || 500;
  return res.status(status).json({ error: err.message || "Content Hub update failed", code: err.code || "content_hub_error" });
}

export const contentHubRouter = Router();
contentHubRouter.use(requireTrialAuth);

/** Create or upsert one Q&A. Body: a Q&A item with a client-generated id. */
contentHubRouter.post("/qas", (req, res) => {
  try {
    const tenantId = req.trialTenant.id;
    const incoming = normalizeIncoming(req.body || {});
    const list = readLibrary(tenantId);
    if (list.length >= MAX_QAS && !list.some((q) => q.id === incoming.id)) {
      return res.status(409).json({ error: `Content Hub is full (${MAX_QAS} Q&As).`, code: "content_hub_full" });
    }
    const { item, created } = upsertInto(list, incoming, new Date().toISOString());
    writeLibrary(tenantId, list);
    return res.status(created ? 201 : 200).json({ item });
  } catch (err) {
    return sendError(res, err);
  }
});

/** Upsert many Q&As in one request (workspace extraction, source doc re-split). Body: { items: [...] }. */
contentHubRouter.post("/qas/bulk", (req, res) => {
  try {
    const tenantId = req.trialTenant.id;
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length > MAX_BULK) {
      return res.status(413).json({ error: `Send at most ${MAX_BULK} Q&As per request.`, code: "content_hub_bulk_too_large" });
    }
    const normalized = items.map((raw) => normalizeIncoming(raw));
    const list = readLibrary(tenantId);
    const now = new Date().toISOString();
    let created = 0;
    let updated = 0;
    for (const incoming of normalized) {
      if (list.length >= MAX_QAS && !list.some((q) => q.id === incoming.id)) break;
      const r = upsertInto(list, incoming, now);
      if (r.created) created += 1;
      else updated += 1;
    }
    writeLibrary(tenantId, list);
    return res.json({ created, updated, total: list.length });
  } catch (err) {
    return sendError(res, err);
  }
});

/** Partial update of one Q&A (question, answer, tags, ...). */
contentHubRouter.patch("/qas/:id", (req, res) => {
  try {
    const tenantId = req.trialTenant.id;
    const id = String(req.params.id || "");
    const list = readLibrary(tenantId);
    const idx = list.findIndex((q) => q.id === id);
    if (idx < 0) {
      return res.status(404).json({ error: "Q&A not found.", code: "content_hub_not_found" });
    }
    const body = req.body || {};
    const prev = list[idx];
    const next = { ...prev };
    if (body.question !== undefined) {
      const q = String(body.question ?? "").trim().slice(0, MAX_QUESTION);
      if (!q) return res.status(400).json({ error: "Question text is required.", code: "content_hub_invalid" });
      next.question = q;
    }
    if (body.answer !== undefined) {
      next.answer = String(body.answer ?? "").trim().slice(0, MAX_ANSWER) || "(No answer text)";
    }
    if (body.tags !== undefined) next.tags = cleanTags(body.tags);
    if (body.sourceDocumentId !== undefined) {
      next.sourceDocumentId = body.sourceDocumentId ? String(body.sourceDocumentId).slice(0, 200) : null;
    }
    next.updatedAt = new Date().toISOString();
    list[idx] = next;
    writeLibrary(tenantId, list);
    return res.json({ item: next });
  } catch (err) {
    return sendError(res, err);
  }
});

/** Delete one Q&A. */
contentHubRouter.delete("/qas/:id", (req, res) => {
  try {
    const tenantId = req.trialTenant.id;
    const id = String(req.params.id || "");
    const list = readLibrary(tenantId);
    const next = list.filter((q) => q.id !== id);
    if (next.length === list.length) {
      return res.status(404).json({ error: "Q&A not found.", code: "content_hub_not_found" });
    }
    writeLibrary(tenantId, next);
    return res.json({ ok: true, id, total: next.length });
  } catch (err) {
    return sendError(res, err);
  }
});

/** Delete all Q&As that came from one source document (used before re-splitting it). */
contentHubRouter.delete("/qas", (req, res) => {
  try {
    const tenantId = req.trialTenant.id;
    const sourceDocumentId = req.query.sourceDocumentId ? String(req.query.sourceDocumentId) : "";
    if (!sourceDocumentId) {
      return res.status(400).json({ error: "sourceDocumentId is required.", code: "content_hub_invalid" });
    }
    const list = readLibrary(tenantId);
    const next = list.filter((q) => q.sourceDocumentId !== sourceDocumentId);
    writeLibrary(tenantId, next);
    return res.json({ ok: true, removed: list.length - next.length, total: next.length });
  } catch (err) {
    return sendError(res, err);
  }
});
