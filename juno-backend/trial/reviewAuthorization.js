import { isDeepStrictEqual } from "node:util";
import { hasCapability, normalizeRole } from "../planPolicy.js";

function fail(status, code) { throw Object.assign(new Error(code.replaceAll("_", " ")), { status, code }); }

function byId(blob) {
  if (!Array.isArray(blob?.pursuits)) fail(400, "invalid_reviews");
  const map = new Map();
  for (const p of blob.pursuits) {
    if (!p || typeof p.id !== "string" || !p.id.trim() || map.has(p.id)) fail(400, "invalid_review_id");
    map.set(p.id, p);
  }
  return map;
}

// Signed records are immutable through the replace/delete blob endpoints, even for an approver.
export function guardReviewReplace(before, after, entitlements) {
  const prev = byId(before), next = byId(after);
  for (const [id, p] of prev) {
    if (p.approval || p.locked) {
      const incoming = next.get(id);
      if (!incoming) fail(403, "signed_review_locked");
      // Older clients keep only by/at/note when normalizing an approval.
      if (p.approval?.userId && incoming.approval && !Object.hasOwn(incoming.approval, "userId"))
        incoming.approval = { ...incoming.approval, userId: p.approval.userId };
      if (!isDeepStrictEqual(p, incoming)) fail(403, "signed_review_locked");
    }
  }
  for (const [id, p] of next) {
    const old = prev.get(id);
    if (!(old?.approval || old?.locked) && (p.approval != null || p.locked)) fail(403, "signoff_action_required");
    if ((old?.team?.approver || "") !== (p.team?.approver || "") &&
        (!hasCapability(entitlements, "approveReviews") ||
          !["proposal manager", "owner", "admin", "administrator"].includes(normalizeRole(entitlements.role))))
      fail(403, "cannot_assign_approver");
  }
}

export function applyReviewDecision(blob, id, action, actor, note, entitlements) {
  if (!hasCapability(entitlements, "approveReviews") || actor.tenantId !== entitlements.tenantId)
    fail(403, "approver_required");
  const p = byId(blob).get(id);
  if (!p) fail(404, "review_not_found");
  const assigned = p.team?.approver;
  const matches = value => typeof value === "string" &&
    (value === actor.id || (!!actor.email && value.trim().toLowerCase() === actor.email.toLowerCase()));
  if (!matches(assigned)) fail(403, "assigned_approver_required");
  let replacement;
  if (action === "withdraw") {
    if (p.approval && !matches(p.approval.userId ?? p.approval.by)) fail(403, "original_signer_required");
    replacement = { ...p, approval: null, locked: false };
  } else {
    if (p.approval) {
      if (matches(p.approval.userId ?? p.approval.by)) return blob;
      fail(403, "signed_review_locked");
    }
    if (!Array.isArray(p.gates) || !p.gates.length || new Set(p.gates.map(g => g?.k)).size !== p.gates.length || !p.gates.every(g => g &&
        ["blue", "pink", "red", "green", "gold"].includes(g.k) && ["done", "skipped"].includes(g.status) &&
        Array.isArray(g.items) && g.items.every(i => i && ["major", "minor", "info"].includes(i.sev) &&
          ["open", "closed"].includes(i.status) && (i.sev !== "major" || i.status === "closed"))) ||
        !Array.isArray(p.criteria) || !Array.isArray(p.sections) ||
        !p.criteria.every(c => c?.sectionId && p.sections.some(s => s?.id === c.sectionId)))
      fail(409, "review_not_ready");
    replacement = { ...p, locked: true, approval: { by: actor.email, userId: actor.id,
      at: new Date().toISOString().slice(0, 10), note: typeof note === "string" ? note.trim().slice(0, 2000) : "" } };
  }
  return { ...blob, pursuits: blob.pursuits.map(item => item.id === id ? replacement : item) };
}
