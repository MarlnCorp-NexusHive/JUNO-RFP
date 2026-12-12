import { canAccess, isAccountSession, requireAccess } from "../../../services/entitlements.js";
import { scopedStorageKey, isScopedStorageEventKey } from "../../../services/tenantScopedStorage.js";
import {
  canUseTrialFeatures,
  decideColorReview,
  loadTrialFeatureData,
  persistTrialFeatureData,
} from "../../../services/trialFeatureApi.js";

const BASE_KEY = "juno_color_reviews";
export const COLOR_REVIEWS_CHANGED_EVENT = "juno-color-reviews-changed";
export const TRIAL_FEATURE_KEY = "colorReviews";

export const COLOR_GATES = [
  {
    id: "blue",
    label: "Blue team",
    purpose: "Capture strategy",
    charter: "Is the win strategy and solution shape right before writing?",
    color: "#2563EB",
    bg: "#DBEAFE",
  },
  {
    id: "pink",
    label: "Pink team",
    purpose: "Storyboard & draft",
    charter: "Is structure compliant and is the story coherent? Not prose polish.",
    color: "#DB2777",
    bg: "#FCE7F3",
  },
  {
    id: "red",
    label: "Red team",
    purpose: "Evaluator’s view",
    charter: "Would an independent evaluator score this well against published criteria?",
    color: "#DC2626",
    bg: "#FEE2E2",
  },
  {
    id: "green",
    label: "Green team",
    purpose: "Pricing",
    charter: "Is price/commercial right and aligned to the technical narrative?",
    color: "#059669",
    bg: "#D1FAE5",
  },
  {
    id: "gold",
    label: "Gold team",
    purpose: "Executive sign-off",
    charter: "Verification gate: findings closed, matrix complete, ready to authorize.",
    color: "#B45309",
    bg: "#FEF3C7",
  },
];

export const GATE_BY_ID = Object.fromEntries(COLOR_GATES.map((g) => [g.id, g]));
export const GATE_IDS = COLOR_GATES.map((g) => g.id);
const VALID_GATE = new Set(GATE_IDS);
const VALID_STATUS = new Set(["scheduled", "active", "done", "skipped"]);
const VALID_SEV = new Set(["major", "minor", "info"]);
const VALID_ITEM_STATUS = new Set(["open", "closed"]);
const VALID_TYPES = new Set(["grant", "rfp", "rfi", "tender"]);

/** APMP-friendly 1–5 adjectival scale for Red Team. */
export const SCORE_SCALE = [
  { value: 1, label: "Unacceptable" },
  { value: 2, label: "Marginal" },
  { value: 3, label: "Acceptable" },
  { value: 4, label: "Good" },
  { value: 5, label: "Outstanding" },
];

const EMPTY = { pursuits: [] };

function offIso(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function newId(prefix = "cr") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function clampScore(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(1, Math.min(5, Math.round(n)));
}

function normalizeGateStatus(status) {
  const s = String(status || "").toLowerCase();
  return VALID_STATUS.has(s) ? s : "scheduled";
}

function normalizeSev(sev) {
  const s = String(sev || "").toLowerCase();
  return VALID_SEV.has(s) ? s : "minor";
}

function normalizeItemStatus(status) {
  return String(status || "").toLowerCase() === "closed" ? "closed" : "open";
}

function normalizeChecklist(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    winThemes: Boolean(src.winThemes),
    competitors: Boolean(src.competitors),
    solutionShape: Boolean(src.solutionShape),
    writersAssigned: Boolean(src.writersAssigned),
    structureMapped: Boolean(src.structureMapped),
    requirementsCovered: Boolean(src.requirementsCovered),
    winThemesVisible: Boolean(src.winThemesVisible),
    priceAssumptions: Boolean(src.priceAssumptions),
    riskProvisions: Boolean(src.riskProvisions),
    techAligned: Boolean(src.techAligned),
    majorsClosed: Boolean(src.majorsClosed),
    matrixComplete: Boolean(src.matrixComplete),
    priceApproved: Boolean(src.priceApproved),
    formsAttached: Boolean(src.formsAttached),
  };
}

function normalizeScoreEntry(raw = {}) {
  const s = Number(raw.s);
  return {
    s: Number.isFinite(s) && s > 0 ? clampScore(s) : 0,
    str: String(raw.str || "").trim(),
    weak: String(raw.weak || "").trim(),
  };
}

function normalizeItem(raw = {}, gateId = "") {
  return {
    id: String(raw.id || newId("item")),
    sec: String(raw.sec || "").trim(),
    text: String(raw.text || "").trim() || "Untitled finding",
    sev: normalizeSev(raw.sev),
    status: normalizeItemStatus(raw.status),
    by: String(raw.by || "").trim() || "reviewer",
    gate: VALID_GATE.has(raw.gate) ? raw.gate : gateId || "",
  };
}

function normalizeGate(raw = {}) {
  const k = VALID_GATE.has(raw.k) ? raw.k : "blue";
  const scoresIn = raw.scores && typeof raw.scores === "object" ? raw.scores : {};
  const scores = {};
  for (const [secId, entry] of Object.entries(scoresIn)) {
    scores[secId] = normalizeScoreEntry(entry);
  }
  const items = Array.isArray(raw.items)
    ? raw.items.map((it) => normalizeItem(it, k))
    : [];
  return {
    k,
    status: normalizeGateStatus(raw.status),
    due: raw.due ? String(raw.due).slice(0, 10) : offIso(14),
    scores,
    items,
    checklist: normalizeChecklist(raw.checklist),
  };
}

function normalizeSection(raw = {}) {
  return {
    id: String(raw.id || newId("sec")),
    title: String(raw.title || "").trim() || "Untitled section",
    owner: String(raw.owner || "").trim(),
    status: String(raw.status || "todo").trim() || "todo",
  };
}

function normalizeCriterion(raw = {}) {
  const pts = Math.max(0, Math.round(Number(raw.pts) || 0));
  return {
    id: String(raw.id || newId("crit")),
    ref: String(raw.ref || "").trim(),
    text: String(raw.text || "").trim() || "Evaluation factor",
    pts,
    sectionId: String(raw.sectionId || "").trim(),
  };
}

function defaultGates(ids = GATE_IDS) {
  return ids.map((k, i) =>
    normalizeGate({
      k,
      status: i === 0 ? "active" : "scheduled",
      due: offIso(4 + i * 5),
      scores: {},
      items: [],
      checklist: {},
    }),
  );
}

export function normalizePursuit(raw = {}) {
  const type = VALID_TYPES.has(raw.type) ? raw.type : "grant";
  const sections = Array.isArray(raw.sections)
    ? raw.sections.map(normalizeSection)
    : [];
  const criteria = Array.isArray(raw.criteria)
    ? raw.criteria.map(normalizeCriterion)
    : [];
  let gates = Array.isArray(raw.gates) && raw.gates.length
    ? raw.gates.map(normalizeGate)
    : defaultGates();
  // Ensure unique gate keys; keep first of each color.
  const seen = new Set();
  gates = gates.filter((g) => {
    if (seen.has(g.k)) return false;
    seen.add(g.k);
    return true;
  });
  const team = raw.team && typeof raw.team === "object" ? raw.team : {};
  const approval =
    raw.approval && typeof raw.approval === "object" && raw.approval.by
      ? {
          by: String(raw.approval.by).trim(),
          ...(raw.approval.userId ? { userId: raw.approval.userId } : {}),
          at: String(raw.approval.at || "").slice(0, 10) || offIso(0),
          note: String(raw.approval.note || "").trim(),
        }
      : null;
  return {
    id: String(raw.id || newId("prs")),
    name: String(raw.name || "").trim() || "Untitled pursuit",
    type,
    buyer: String(raw.buyer || "").trim(),
    due: raw.due ? String(raw.due).slice(0, 10) : offIso(30),
    sections,
    criteria,
    gates,
    team: {
      writers: Array.isArray(team.writers) ? team.writers.map(String) : [],
      reviewers: Array.isArray(team.reviewers) ? team.reviewers.map(String) : [],
      approver: String(team.approver || "").trim(),
    },
    approval,
    locked: Boolean(raw.locked || approval),
  };
}

function isSeedId(id) {
  const s = String(id || "");
  return s.startsWith("demo-") || s.startsWith("seed-");
}

function normalizeBlob(data) {
  const raw = Array.isArray(data?.pursuits) ? data.pursuits : [];
  const pursuits = raw.filter((p) => !isSeedId(p?.id)).map(normalizePursuit);
  return { pursuits };
}

function storageKey() {
  return scopedStorageKey(BASE_KEY);
}

function readRaw() {
  if (isAccountSession() && !canAccess("colorReviews")) return { pursuits: [] };
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return { pursuits: [] };
    return normalizeBlob(JSON.parse(raw));
  } catch {
    return { pursuits: [] };
  }
}

async function persistCompanyWide(blob) {
  if (!canUseTrialFeatures()) return;
  await persistTrialFeatureData(TRIAL_FEATURE_KEY, normalizeBlob(blob));
}

function writeRaw(blob) {
  if (isAccountSession()) requireAccess("colorReviews");
  const next = normalizeBlob(blob);
  try {
    localStorage.setItem(storageKey(), JSON.stringify(next));
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new CustomEvent(COLOR_REVIEWS_CHANGED_EVENT, { detail: next }));
  } catch {
    /* ignore */
  }
  void persistCompanyWide(next);
  return next;
}

/** Demo seed: one grant (NOFO points) and one RFP (Section M-style weights). */
export function getDemoColorReviews() {
  const grant = normalizePursuit({
    id: "demo-prs-grant",
    name: "EDA AI-Ready Workforce",
    type: "grant",
    buyer: "U.S. Economic Development Administration",
    due: offIso(15),
    sections: [
      { id: "s1", title: "Organizational capacity", owner: "ana", status: "final" },
      { id: "s2", title: "Staffing approach", owner: "maya", status: "drafted" },
      { id: "s3", title: "Past performance", owner: "sam", status: "drafted" },
      { id: "s4", title: "Evaluation plan", owner: "sam", status: "todo" },
      { id: "s5", title: "Data security plan", owner: "dev", status: "sme" },
      { id: "s6", title: "Budget narrative", owner: "priya", status: "todo" },
      { id: "s7", title: "Sustainability", owner: "rosa", status: "todo" },
    ],
    criteria: [
      { id: "c1", ref: "L.4.1", text: "Organization and capacity to manage federal awards", pts: 10, sectionId: "s1" },
      { id: "c2", ref: "L.4.2", text: "Staffing approach and key personnel", pts: 20, sectionId: "s2" },
      { id: "c3", ref: "L.4.3", text: "Past performance with quantified outcomes", pts: 20, sectionId: "s3" },
      { id: "c4", ref: "L.4.4", text: "Evaluation plan and performance measures", pts: 15, sectionId: "s4" },
      { id: "c5", ref: "L.5.1", text: "Data security plan for participant records", pts: 10, sectionId: "s5" },
      { id: "c6", ref: "L.5.2", text: "Budget narrative justifying all costs", pts: 15, sectionId: "s6" },
      { id: "c7", ref: "L.5.3", text: "Sustainability after the award", pts: 10, sectionId: "s7" },
    ],
    gates: [
      {
        k: "blue",
        status: "done",
        due: offIso(-4),
        checklist: {
          winThemes: true,
          competitors: true,
          solutionShape: true,
          writersAssigned: true,
        },
      },
      {
        k: "pink",
        status: "active",
        due: offIso(4),
        scores: {
          s2: { s: 3, str: "Clear roles and weekly reviews", weak: "No org chart; resumes not referenced" },
          s3: { s: 3, str: "Quantified placement outcomes", weak: "Only one reference; need three" },
        },
        items: [
          {
            id: "demo-i1",
            sec: "s3",
            text: "Past performance lacks a second and third reference with quantified outcomes",
            sev: "major",
            status: "open",
            by: "rosa",
            gate: "pink",
          },
          {
            id: "demo-i2",
            sec: "s2",
            text: "Staffing chart does not match section L.4.2",
            sev: "minor",
            status: "closed",
            by: "dev",
            gate: "pink",
          },
          {
            id: "demo-i3",
            sec: "s1",
            text: "Win theme missing from the opening of the narrative",
            sev: "minor",
            status: "open",
            by: "rosa",
            gate: "pink",
          },
        ],
        checklist: {
          structureMapped: true,
          requirementsCovered: false,
          winThemesVisible: false,
        },
      },
      { k: "red", status: "scheduled", due: offIso(9) },
      { k: "green", status: "scheduled", due: offIso(12) },
      { k: "gold", status: "scheduled", due: offIso(14) },
    ],
    team: {
      writers: ["maya", "sam"],
      reviewers: ["rosa", "dev"],
      approver: "rosa",
    },
    approval: null,
  });

  const rfp = normalizePursuit({
    id: "demo-prs-rfp",
    name: "Statewide Case Management Platform",
    type: "rfp",
    buyer: "State Dept. of Human Services (sample)",
    due: offIso(28),
    sections: [
      { id: "s1", title: "Relevant experience", owner: "maya", status: "drafted" },
      { id: "s2", title: "Implementation approach", owner: "dev", status: "todo" },
      { id: "s3", title: "Security and hosting", owner: "dev", status: "todo" },
      { id: "s4", title: "Pricing", owner: "rosa", status: "todo" },
    ],
    criteria: [
      { id: "c1", ref: "M.3.1", text: "Experience with similar agencies", pts: 25, sectionId: "s1" },
      { id: "c2", ref: "M.3.2", text: "Soundness of approach and timeline", pts: 25, sectionId: "s2" },
      { id: "c3", ref: "M.3.3", text: "Security, hosting, and data protection", pts: 20, sectionId: "s3" },
      { id: "c4", ref: "M.4.1", text: "Cost proposal / price realism", pts: 30, sectionId: "s4" },
    ],
    gates: [
      {
        k: "blue",
        status: "active",
        due: offIso(5),
        checklist: {
          winThemes: false,
          competitors: false,
          solutionShape: true,
          writersAssigned: true,
        },
      },
      { k: "pink", status: "scheduled", due: offIso(14) },
      { k: "red", status: "scheduled", due: offIso(21) },
      { k: "green", status: "scheduled", due: offIso(24) },
      { k: "gold", status: "scheduled", due: offIso(26) },
    ],
    team: {
      writers: ["maya"],
      reviewers: ["rosa"],
      approver: "rosa",
    },
    approval: null,
  });

  return [grant, rfp];
}

/** Weighted preview: maps 1–5 score to points for each criterion. */
export function computeWeightedRedScore(pursuit) {
  const p = normalizePursuit(pursuit || {});
  const red = p.gates.find((g) => g.k === "red") || null;
  const scores = red?.scores || {};
  let earned = 0;
  let possible = 0;
  const rows = p.criteria.map((c) => {
    possible += c.pts;
    const entry = scores[c.sectionId] || scores[c.id] || { s: 0 };
    const rating = Number(entry.s) || 0;
    const factor = rating > 0 ? rating / 5 : 0;
    const points = Math.round(c.pts * factor * 10) / 10;
    earned += points;
    return {
      criterionId: c.id,
      sectionId: c.sectionId,
      ref: c.ref,
      text: c.text,
      pts: c.pts,
      rating,
      points,
      str: entry.str || "",
      weak: entry.weak || "",
    };
  });
  earned = Math.round(earned * 10) / 10;
  const pct = possible > 0 ? Math.round((earned / possible) * 1000) / 10 : 0;
  return { earned, possible, pct, rows };
}

export function listFindings(pursuit) {
  const p = normalizePursuit(pursuit || {});
  const out = [];
  for (const g of p.gates) {
    for (const it of g.items) {
      out.push({ ...it, gate: it.gate || g.k });
    }
  }
  return out;
}

export function countOpenMajors(pursuit) {
  return listFindings(pursuit).filter((i) => i.status === "open" && i.sev === "major").length;
}

export function countOpenFindings(pursuit) {
  return listFindings(pursuit).filter((i) => i.status === "open").length;
}

export function currentGate(pursuit) {
  const p = normalizePursuit(pursuit || {});
  return p.gates.find((g) => g.status === "active") || null;
}

/**
 * Approver sign-off checklist (hard gates).
 * Returns array of [labelKey, ok, detail].
 */
export function getSignOffChecks(pursuit) {
  const p = normalizePursuit(pursuit || {});
  const allGatesOk = p.gates.length > 0
    && p.gates.every((g) => g.status === "done" || g.status === "skipped");
  const majors = countOpenMajors(p);
  const open = countOpenFindings(p);
  const matrixOk = p.criteria.length === 0
    ? true
    : p.criteria.every((c) => p.sections.some((s) => s.id === c.sectionId));
  const green = p.gates.find((g) => g.k === "green");
  const priceOk = Boolean(
    !green
      || green.status === "done"
      || green.status === "skipped"
      || green.checklist?.priceApproved
      || green.checklist?.techAligned,
  );
  const gold = p.gates.find((g) => g.k === "gold");
  const goldChecklistOk = Boolean(
    !gold
      || gold.status === "skipped"
      || (
        (gold.checklist?.majorsClosed || majors === 0)
        && gold.checklist?.matrixComplete
        && gold.checklist?.priceApproved
        && gold.checklist?.formsAttached
      )
      || gold.status === "done",
  );
  return [
    ["allGatesComplete", allGatesOk, String(p.gates.filter((g) => g.status === "done" || g.status === "skipped").length)],
    ["noOpenMajors", majors === 0, String(majors)],
    ["approverSet", Boolean(p.team.approver), p.team.approver || ""],
    ["matrixMapped", matrixOk, String(p.criteria.length)],
    ["priceGate", priceOk, green?.status || "n/a"],
    ["goldChecklist", goldChecklistOk || allGatesOk, gold?.status || "n/a"],
    ["findingsNoted", true, String(open)],
  ];
}

export function canApprovePursuit(pursuit) {
  return getSignOffChecks(pursuit)
    .filter(([key]) => key !== "findingsNoted" && key !== "goldChecklist")
    .every(([, ok]) => ok);
}

/** Packet unlocked after Approver sign-off (submission-ready summary). */
export function buildSubmissionPacket(pursuit) {
  const p = normalizePursuit(pursuit || {});
  const red = computeWeightedRedScore(p);
  const findings = listFindings(p);
  return {
    kind: "juno-color-review-submission",
    version: 1,
    exportedAt: new Date().toISOString(),
    pursuit: {
      id: p.id,
      name: p.name,
      type: p.type,
      buyer: p.buyer,
      due: p.due,
    },
    approval: p.approval,
    team: p.team,
    gates: p.gates.map((g) => ({
      k: g.k,
      status: g.status,
      due: g.due,
      openItems: g.items.filter((i) => i.status === "open").length,
      scores: g.scores,
    })),
    criteria: p.criteria,
    sections: p.sections,
    redScore: {
      earned: red.earned,
      possible: red.possible,
      pct: red.pct,
      rows: red.rows,
    },
    findings,
    openMajors: countOpenMajors(p),
    openFindings: countOpenFindings(p),
    submissionReady: Boolean(p.approval),
  };
}

/** Red cannot be marked done while open majors remain (hard warn). */
export function canCompleteRedGate(pursuit) {
  return countOpenMajors(pursuit) === 0;
}

export function getColorReviewsData() {
  return readRaw();
}

export function listPursuits({ demo = false } = {}) {
  if (demo) return getDemoColorReviews();
  return readRaw().pursuits;
}

export function getPursuit(id, { demo = false } = {}) {
  return listPursuits({ demo }).find((p) => p.id === id) || null;
}

function updatePursuitInStore(id, updater) {
  const data = readRaw();
  const idx = data.pursuits.findIndex((p) => p.id === id);
  if (idx < 0) return null;
  const next = normalizePursuit(updater(data.pursuits[idx]));
  const pursuits = data.pursuits.map((p, i) => (i === idx ? next : p));
  writeRaw({ pursuits });
  return next;
}

export function addPursuit(input = {}) {
  const data = readRaw();
  const pursuit = normalizePursuit({
    ...input,
    id: newId("prs"),
    gates: input.gates || defaultGates(),
  });
  writeRaw({ pursuits: [pursuit, ...data.pursuits] });
  return pursuit;
}

export function removePursuit(id) {
  const data = readRaw();
  return writeRaw({ pursuits: data.pursuits.filter((p) => p.id !== id) });
}

export function updatePursuitTeam(id, teamPatch = {}) {
  return updatePursuitInStore(id, (p) => ({
    ...p,
    team: { ...p.team, ...teamPatch },
    approval: null,
    locked: false,
  }));
}

export function startGate(pursuitId, gateId) {
  return updatePursuitInStore(pursuitId, (p) => {
    if (p.locked || p.approval) return p;
    const gates = p.gates.map((g) => {
      if (g.k === gateId) return { ...g, status: "active" };
      if (g.status === "active") return { ...g, status: "scheduled" };
      return g;
    });
    return { ...p, gates, approval: null, locked: false };
  });
}

export function completeGate(pursuitId, gateId, { skip = false } = {}) {
  return updatePursuitInStore(pursuitId, (p) => {
    if (p.locked || p.approval) return p;
    if (gateId === "red" && !skip && !canCompleteRedGate(p)) {
      return p;
    }
    const gates = p.gates.map((g) =>
      g.k === gateId ? { ...g, status: skip ? "skipped" : "done" } : g,
    );
    // Auto-activate next scheduled gate if none active.
    const hasActive = gates.some((g) => g.status === "active");
    if (!hasActive) {
      const next = gates.find((g) => g.status === "scheduled");
      if (next) {
        return {
          ...p,
          gates: gates.map((g) => (g.k === next.k ? { ...g, status: "active" } : g)),
          approval: null,
          locked: false,
        };
      }
    }
    return { ...p, gates, approval: null, locked: false };
  });
}

export function updateGateChecklist(pursuitId, gateId, checklistPatch = {}) {
  return updatePursuitInStore(pursuitId, (p) => {
    if (p.locked || p.approval) return p;
    const gates = p.gates.map((g) =>
      g.k === gateId
        ? { ...g, checklist: normalizeChecklist({ ...g.checklist, ...checklistPatch }) }
        : g,
    );
    return { ...p, gates };
  });
}

export function setSectionScore(pursuitId, gateId, sectionId, scorePatch = {}) {
  return updatePursuitInStore(pursuitId, (p) => {
    if (p.locked || p.approval) return p;
    const gates = p.gates.map((g) => {
      if (g.k !== gateId) return g;
      const prev = g.scores[sectionId] || { s: 0, str: "", weak: "" };
      const next = normalizeScoreEntry({ ...prev, ...scorePatch });
      return { ...g, scores: { ...g.scores, [sectionId]: next } };
    });
    return { ...p, gates };
  });
}

export function addFinding(pursuitId, gateId, input = {}) {
  return updatePursuitInStore(pursuitId, (p) => {
    if (p.locked || p.approval) return p;
    const item = normalizeItem({ ...input, gate: gateId }, gateId);
    const gates = p.gates.map((g) =>
      g.k === gateId ? { ...g, items: [item, ...g.items] } : g,
    );
    return { ...p, gates, approval: null, locked: false };
  });
}

export function updateFinding(pursuitId, itemId, patch = {}) {
  return updatePursuitInStore(pursuitId, (p) => {
    if (p.locked || p.approval) return p;
    const gates = p.gates.map((g) => ({
      ...g,
      items: g.items.map((it) => {
        if (it.id !== itemId) return it;
        return normalizeItem(
          {
            ...it,
            ...patch,
            id: it.id,
            gate: it.gate || g.k,
          },
          it.gate || g.k,
        );
      }),
    }));
    return { ...p, gates, approval: null, locked: false };
  });
}

export function approvePursuit(pursuitId, { by, note } = {}) {
  if (canUseTrialFeatures()) return applyServerDecision(pursuitId, "signoff");
  return updatePursuitInStore(pursuitId, (p) => {
    if (!canApprovePursuit(p)) return p;
    const approver = String(by || p.team.approver || "").trim();
    if (!approver) return p;
    return {
      ...p,
      approval: { by: approver, at: offIso(0), note: String(note || "").trim() },
      locked: true,
    };
  });
}

export function withdrawApproval(pursuitId) {
  if (canUseTrialFeatures()) return applyServerDecision(pursuitId, "withdraw");
  return updatePursuitInStore(pursuitId, (p) => ({
    ...p,
    approval: null,
    locked: false,
  }));
}

async function applyServerDecision(pursuitId, action) {
  const key = storageKey();
  const remote = await decideColorReview(pursuitId, action);
  if (key !== storageKey()) return;
  const next = normalizeBlob(remote);
  localStorage.setItem(key, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(COLOR_REVIEWS_CHANGED_EVENT, { detail: next }));
}

/** Demo-mode mutations stay in-memory via a session cache so UI can still interact. */
let demoCache = null;

export function getDemoCache() {
  if (!demoCache) {
    demoCache = { pursuits: getDemoColorReviews().map((p) => ({ ...p })) };
  }
  return demoCache;
}

export function resetDemoCache() {
  demoCache = { pursuits: getDemoColorReviews().map((p) => ({ ...p })) };
  return demoCache;
}

function writeDemo(updater) {
  const cache = getDemoCache();
  const nextPursuits = updater(cache.pursuits.map((p) => ({ ...p })));
  demoCache = { pursuits: nextPursuits.map((p) => normalizePursuit(p)) };
  try {
    window.dispatchEvent(new CustomEvent(COLOR_REVIEWS_CHANGED_EVENT, { detail: demoCache }));
  } catch {
    /* ignore */
  }
  return demoCache;
}

function updateDemoPursuit(id, updater) {
  return writeDemo((pursuits) => {
    const idx = pursuits.findIndex((p) => p.id === id);
    if (idx < 0) return pursuits;
    const next = normalizePursuit(updater(pursuits[idx]));
    return pursuits.map((p, i) => (i === idx ? next : p));
  }).pursuits.find((p) => p.id === id) || null;
}

/** Unified mutators that respect demo vs trial/local store. */
export function mutateStartGate(pursuitId, gateId, { demo = false } = {}) {
  if (demo) {
    return updateDemoPursuit(pursuitId, (p) => {
      if (p.locked || p.approval) return p;
      const gates = p.gates.map((g) => {
        if (g.k === gateId) return { ...g, status: "active" };
        if (g.status === "active") return { ...g, status: "scheduled" };
        return g;
      });
      return { ...p, gates, approval: null, locked: false };
    });
  }
  return startGate(pursuitId, gateId);
}

export function mutateCompleteGate(pursuitId, gateId, opts = {}) {
  const { demo = false, skip = false } = opts;
  if (demo) {
    return updateDemoPursuit(pursuitId, (p) => {
      if (p.locked || p.approval) return p;
      if (gateId === "red" && !skip && !canCompleteRedGate(p)) return p;
      let gates = p.gates.map((g) =>
        g.k === gateId ? { ...g, status: skip ? "skipped" : "done" } : g,
      );
      if (!gates.some((g) => g.status === "active")) {
        const next = gates.find((g) => g.status === "scheduled");
        if (next) {
          gates = gates.map((g) => (g.k === next.k ? { ...g, status: "active" } : g));
        }
      }
      return { ...p, gates, approval: null, locked: false };
    });
  }
  return completeGate(pursuitId, gateId, { skip });
}

export function mutateChecklist(pursuitId, gateId, patch, { demo = false } = {}) {
  if (demo) {
    return updateDemoPursuit(pursuitId, (p) => {
      if (p.locked || p.approval) return p;
      const gates = p.gates.map((g) =>
        g.k === gateId
          ? { ...g, checklist: normalizeChecklist({ ...g.checklist, ...patch }) }
          : g,
      );
      return { ...p, gates };
    });
  }
  return updateGateChecklist(pursuitId, gateId, patch);
}

export function mutateScore(pursuitId, gateId, sectionId, scorePatch, { demo = false } = {}) {
  if (demo) {
    return updateDemoPursuit(pursuitId, (p) => {
      if (p.locked || p.approval) return p;
      const gates = p.gates.map((g) => {
        if (g.k !== gateId) return g;
        const prev = g.scores[sectionId] || { s: 0, str: "", weak: "" };
        return {
          ...g,
          scores: { ...g.scores, [sectionId]: normalizeScoreEntry({ ...prev, ...scorePatch }) },
        };
      });
      return { ...p, gates };
    });
  }
  return setSectionScore(pursuitId, gateId, sectionId, scorePatch);
}

export function mutateAddFinding(pursuitId, gateId, input, { demo = false } = {}) {
  if (demo) {
    return updateDemoPursuit(pursuitId, (p) => {
      if (p.locked || p.approval) return p;
      const item = normalizeItem({ ...input, gate: gateId }, gateId);
      const gates = p.gates.map((g) =>
        g.k === gateId ? { ...g, items: [item, ...g.items] } : g,
      );
      return { ...p, gates, approval: null, locked: false };
    });
  }
  return addFinding(pursuitId, gateId, input);
}

export function mutateUpdateFinding(pursuitId, itemId, patch, { demo = false } = {}) {
  if (demo) {
    return updateDemoPursuit(pursuitId, (p) => {
      if (p.locked || p.approval) return p;
      const gates = p.gates.map((g) => ({
        ...g,
        items: g.items.map((it) =>
          it.id === itemId
            ? normalizeItem({ ...it, ...patch, id: it.id, gate: it.gate || g.k }, it.gate || g.k)
            : it,
        ),
      }));
      return { ...p, gates, approval: null, locked: false };
    });
  }
  return updateFinding(pursuitId, itemId, patch);
}

export function mutateApprove(pursuitId, opts = {}) {
  const { demo = false, by, note } = opts;
  if (demo) {
    return updateDemoPursuit(pursuitId, (p) => {
      if (!canApprovePursuit(p)) return p;
      const approver = String(by || p.team.approver || "").trim();
      if (!approver) return p;
      return {
        ...p,
        approval: { by: approver, at: offIso(0), note: String(note || "").trim() },
        locked: true,
      };
    });
  }
  return approvePursuit(pursuitId, { by, note });
}

export function mutateWithdraw(pursuitId, { demo = false } = {}) {
  if (demo) {
    return updateDemoPursuit(pursuitId, (p) => ({ ...p, approval: null, locked: false }));
  }
  return withdrawApproval(pursuitId);
}

export function mutateUpdateTeam(pursuitId, teamPatch = {}, { demo = false } = {}) {
  if (demo) {
    return updateDemoPursuit(pursuitId, (p) => ({
      ...p,
      team: { ...p.team, ...teamPatch },
      approval: null,
      locked: false,
    }));
  }
  return updatePursuitTeam(pursuitId, teamPatch);
}

export function mutateAddPursuit(input = {}, { demo = false } = {}) {
  if (demo) {
    const pursuit = normalizePursuit({
      ...input,
      id: newId("prs"),
      gates: input.gates || defaultGates(),
    });
    writeDemo((pursuits) => [pursuit, ...pursuits]);
    return pursuit;
  }
  return addPursuit(input);
}

export async function hydrateColorReviewsFromServer(opts = {}) {
  const notify = opts.notify !== false;
  if (!canUseTrialFeatures()) return readRaw();
  try {
    const remote = await loadTrialFeatureData(TRIAL_FEATURE_KEY, EMPTY);
    const next = normalizeBlob(remote);
    const nextJson = JSON.stringify(next);
    const prevJson = localStorage.getItem(storageKey());
    if (prevJson === nextJson) return readRaw();
    localStorage.setItem(storageKey(), nextJson);
    if (notify) {
      try {
        window.dispatchEvent(new CustomEvent(COLOR_REVIEWS_CHANGED_EVENT, { detail: next }));
      } catch {
        /* ignore */
      }
    }
    return readRaw();
  } catch {
    return readRaw();
  }
}

export function subscribeColorReviews(handler) {
  if (typeof handler !== "function") return () => {};
  const onCustom = () => handler(canUseTrialFeatures() ? readRaw() : getDemoCache());
  const onStorage = (e) => {
    if (!e) return;
    if (e.key && isScopedStorageEventKey(e.key, BASE_KEY)) handler(readRaw());
  };
  window.addEventListener(COLOR_REVIEWS_CHANGED_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(COLOR_REVIEWS_CHANGED_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}
