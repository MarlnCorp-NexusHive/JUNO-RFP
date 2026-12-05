/**
 * Go / No-Go bid qualification scoring.
 * Industry-aligned weighted scorecard on three pillars requested for JUNO:
 *  1) Response timeline (RFI / RFP)
 *  2) Resources available
 *  3) Fit to questions in the solicitation
 *
 * Decision bands (set before scoring, not after):
 *  ≥70 → Go · 55–69 → Conditional · <55 → No-Go
 * Hard gate: timeline or resources rated 1 forces No-Go.
 */
import { scopedStorageKey, isScopedStorageEventKey } from "../../../services/tenantScopedStorage.js";
import {
  canUseTrialFeatures,
  loadTrialFeatureData,
  persistTrialFeatureData,
} from "../../../services/trialFeatureApi.js";

const BASE_KEY = "juno_go_no_go";
export const GO_NO_GO_CHANGED_EVENT = "juno-go-no-go-changed";
export const TRIAL_FEATURE_KEY = "goNoGo";

export const PILLARS = [
  {
    id: "timeline",
    weight: 34,
    label: "Response timeline",
    question: "Is the RFI/RFP response window realistic for a quality submission?",
  },
  {
    id: "resources",
    weight: 33,
    label: "Resources available",
    question: "Do we have writers and SMEs available to produce and deliver?",
  },
  {
    id: "questions",
    weight: 33,
    label: "RFP questions fit",
    question: "Can we answer the solicitation questions with existing proof and content?",
  },
];

export const PILLAR_WEIGHTS = Object.fromEntries(PILLARS.map((p) => [p.id, p.weight]));

/** 1–5 adjectival scale shared with color-team Red scoring. */
export const RATING_SCALE = [
  { value: 1, label: "Critical gap" },
  { value: 2, label: "Weak" },
  { value: 3, label: "Adequate" },
  { value: 4, label: "Strong" },
  { value: 5, label: "Excellent" },
];

export const DECISION = {
  GO: "go",
  CONDITIONAL: "conditional",
  NO_GO: "no-go",
};

export const THRESHOLDS = {
  go: 70,
  conditional: 55,
};

const VALID_TYPES = new Set(["rfp", "rfi", "other"]);
const VALID_DECISIONS = new Set(Object.values(DECISION));
const EMPTY = { assessments: [] };

function newId(prefix = "gng") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function clampRating(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(1, Math.min(5, Math.round(n)));
}

function normalizeType(type) {
  const t = String(type || "").toLowerCase();
  return VALID_TYPES.has(t) ? t : "rfp";
}

function daysBetween(fromIso, toIso) {
  if (!fromIso || !toIso) return null;
  const a = new Date(`${String(fromIso).slice(0, 10)}T12:00:00`);
  const b = new Date(`${String(toIso).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/** Suggest a 1–5 timeline rating from calendar days remaining and solicitation type. */
export function suggestTimelineRating(daysRemaining, solicitationType = "rfp") {
  if (daysRemaining == null || !Number.isFinite(Number(daysRemaining))) return null;
  const d = Number(daysRemaining);
  const isRfi = String(solicitationType).toLowerCase() === "rfi";
  if (isRfi) {
    if (d >= 14) return 5;
    if (d >= 10) return 4;
    if (d >= 7) return 3;
    if (d >= 4) return 2;
    return 1;
  }
  // RFP / other — more writing depth expected
  if (d >= 21) return 5;
  if (d >= 14) return 4;
  if (d >= 10) return 3;
  if (d >= 7) return 2;
  return 1;
}

/** Suggest a 1–5 questions rating from answerable / total coverage. */
export function suggestQuestionsRating(answerable, total) {
  if (answerable == null || answerable === "" || total == null || total === "") return null;
  const a = Number(answerable);
  const t = Number(total);
  if (!Number.isFinite(a) || !Number.isFinite(t) || t <= 0) return null;
  const pct = Math.max(0, Math.min(100, (a / t) * 100));
  if (pct >= 90) return 5;
  if (pct >= 75) return 4;
  if (pct >= 55) return 3;
  if (pct >= 35) return 2;
  return 1;
}

export function pillarPercent(rating) {
  const r = clampRating(rating);
  return Math.round((r / 5) * 100);
}

/**
 * Compute overall score % and Go / Conditional / No-Go.
 * @returns {{ pct: number, decision: string, gated: boolean, pillars: object[], hardGateReason: string|null }}
 */
export function computeGoNoGoScore(assessment) {
  const a = assessment || {};
  const timelineR = clampRating(a.timeline?.rating);
  const resourcesR = clampRating(a.resources?.rating);
  const questionsR = clampRating(a.questions?.rating);

  const pillars = [
    {
      id: "timeline",
      weight: PILLAR_WEIGHTS.timeline,
      rating: timelineR,
      pct: pillarPercent(timelineR),
    },
    {
      id: "resources",
      weight: PILLAR_WEIGHTS.resources,
      rating: resourcesR,
      pct: pillarPercent(resourcesR),
    },
    {
      id: "questions",
      weight: PILLAR_WEIGHTS.questions,
      rating: questionsR,
      pct: pillarPercent(questionsR),
    },
  ];

  const weighted = pillars.reduce((sum, p) => sum + (p.weight / 100) * p.pct, 0);
  const pct = Math.round(weighted);

  const hardGate = timelineR <= 1 || resourcesR <= 1;
  let decision = DECISION.NO_GO;
  if (!hardGate) {
    if (pct >= THRESHOLDS.go) decision = DECISION.GO;
    else if (pct >= THRESHOLDS.conditional) decision = DECISION.CONDITIONAL;
    else decision = DECISION.NO_GO;
  }

  const override = String(a.decisionOverride || "").toLowerCase();
  if (VALID_DECISIONS.has(override)) {
    decision = override;
  }

  let hardGateReason = null;
  if (hardGate && !VALID_DECISIONS.has(override)) {
    if (timelineR <= 1 && resourcesR <= 1) {
      hardGateReason = "Timeline and resources are both critical gaps.";
    } else if (timelineR <= 1) {
      hardGateReason = "Response timeline is a critical gap (hard gate).";
    } else {
      hardGateReason = "Resources available is a critical gap (hard gate).";
    }
  }

  return { pct, decision, gated: hardGate, pillars, hardGateReason };
}

function normalizePillar(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rawRating = src.rating;
  // 0 / empty = unscored (allows auto-suggest); clamp only real 1–5 inputs
  const rating =
    rawRating == null || rawRating === "" || Number(rawRating) === 0
      ? 0
      : clampRating(rawRating);
  return {
    rating,
    notes: String(src.notes || ""),
    daysAvailable: src.daysAvailable == null || src.daysAvailable === "" ? null : Number(src.daysAvailable),
    writersAvailable:
      src.writersAvailable == null || src.writersAvailable === ""
        ? null
        : Number(src.writersAvailable),
    totalQuestions:
      src.totalQuestions == null || src.totalQuestions === "" ? null : Number(src.totalQuestions),
    answerableQuestions:
      src.answerableQuestions == null || src.answerableQuestions === ""
        ? null
        : Number(src.answerableQuestions),
  };
}

export function normalizeAssessment(row) {
  if (!row || typeof row !== "object") return null;
  const id = String(row.id || newId());
  const deadline = row.deadline ? String(row.deadline).slice(0, 10) : "";
  const asOf = row.asOf ? String(row.asOf).slice(0, 10) : new Date().toISOString().slice(0, 10);
  const solicitationType = normalizeType(row.solicitationType);
  let timeline = normalizePillar(row.timeline);
  let resources = normalizePillar(row.resources);
  let questions = normalizePillar(row.questions);

  if (deadline && (timeline.daysAvailable == null || timeline.daysAvailable === "")) {
    const days = daysBetween(asOf, deadline);
    if (days != null) timeline = { ...timeline, daysAvailable: days };
  }
  if (!timeline.rating && timeline.daysAvailable != null) {
    const sug = suggestTimelineRating(timeline.daysAvailable, solicitationType);
    if (sug) timeline = { ...timeline, rating: sug };
  }
  if (
    !questions.rating &&
    questions.totalQuestions != null &&
    questions.answerableQuestions != null
  ) {
    const sug = suggestQuestionsRating(questions.answerableQuestions, questions.totalQuestions);
    if (sug) questions = { ...questions, rating: sug };
  }

  const base = {
    id,
    name: String(row.name || "Untitled opportunity").trim() || "Untitled opportunity",
    buyer: String(row.buyer || "").trim(),
    solicitationType,
    deadline,
    asOf,
    timeline,
    resources,
    questions,
    decisionOverride: VALID_DECISIONS.has(String(row.decisionOverride || "").toLowerCase())
      ? String(row.decisionOverride).toLowerCase()
      : null,
    rationale: String(row.rationale || ""),
    createdAt: row.createdAt || new Date().toISOString(),
    updatedAt: row.updatedAt || new Date().toISOString(),
  };

  const score = computeGoNoGoScore(base);
  return {
    ...base,
    scorePct: score.pct,
    decision: score.decision,
    gated: score.gated,
    hardGateReason: score.hardGateReason,
  };
}

function normalizeBlob(data) {
  const assessments = Array.isArray(data?.assessments)
    ? data.assessments.map(normalizeAssessment).filter(Boolean)
    : [];
  return { assessments };
}

function offIso(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function getDemoGoNoGo() {
  return [
    normalizeAssessment({
      id: "gng_demo_1",
      name: "County Benefits Portal Modernization",
      buyer: "County of Riverside",
      solicitationType: "rfp",
      deadline: offIso(18),
      timeline: { rating: 4, notes: "Eighteen calendar days; storyboard already drafted." },
      resources: { rating: 4, writersAvailable: 3, notes: "PM + tech lead + pricing free next two weeks." },
      questions: {
        rating: 4,
        totalQuestions: 42,
        answerableQuestions: 34,
        notes: "Security and SLAs covered in Content Hub; two new architecture Qs.",
      },
      rationale: "Strong fit; keep conditional watch on security questionnaire volume.",
    }),
    normalizeAssessment({
      id: "gng_demo_2",
      name: "Statewide Digital Literacy RFI",
      buyer: "State Education Agency",
      solicitationType: "rfi",
      deadline: offIso(5),
      timeline: { rating: 2, notes: "Five days — RFI is lighter but still tight." },
      resources: { rating: 3, writersAvailable: 1, notes: "One writer can cover if SME hours are booked." },
      questions: {
        rating: 5,
        totalQuestions: 12,
        answerableQuestions: 12,
        notes: "All capability questions map to existing boilerplate.",
      },
    }),
    normalizeAssessment({
      id: "gng_demo_3",
      name: "Transit Analytics Platform",
      buyer: "Metro Transit",
      solicitationType: "rfp",
      deadline: offIso(4),
      timeline: { rating: 1, notes: "Four days for a full technical volume — not viable." },
      resources: { rating: 2, writersAvailable: 1, notes: "Core engineers already on another bid." },
      questions: {
        rating: 3,
        totalQuestions: 55,
        answerableQuestions: 30,
        notes: "Half the evaluation factors need new proof.",
      },
    }),
  ];
}

/* ——— persistence ——— */

let demoCache = null;

function storageKey() {
  return scopedStorageKey(BASE_KEY);
}

function readLocal() {
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return null;
    return normalizeBlob(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeLocal(blob) {
  const normalized = normalizeBlob(blob);
  localStorage.setItem(storageKey(), JSON.stringify(normalized));
  window.dispatchEvent(new CustomEvent(GO_NO_GO_CHANGED_EVENT));
  return normalized;
}

function emitChange() {
  window.dispatchEvent(new CustomEvent(GO_NO_GO_CHANGED_EVENT));
}

export function isDemoProposalManagerSession() {
  try {
    const raw = localStorage.getItem("rbac_current_user");
    if (!raw) return false;
    const user = JSON.parse(raw);
    const username = String(user?.username || "").toLowerCase();
    const role = String(user?.role || "").toLowerCase();
    return username === "proposal_manager" || role === "proposal manager";
  } catch {
    return false;
  }
}

export function getDemoCache() {
  if (!demoCache) {
    const local = readLocal();
    demoCache = local?.assessments?.length
      ? local
      : { assessments: getDemoGoNoGo() };
  }
  return demoCache;
}

export function resetDemoCache() {
  demoCache = { assessments: getDemoGoNoGo() };
  writeLocal(demoCache);
  return demoCache;
}

export function listAssessments() {
  if (canUseTrialFeatures()) {
    const local = readLocal();
    return local?.assessments || [];
  }
  return getDemoCache().assessments;
}

export function getAssessment(id) {
  return listAssessments().find((a) => a.id === id) || null;
}

function persistAssessments(assessments) {
  const blob = normalizeBlob({ assessments });
  if (canUseTrialFeatures()) {
    writeLocal(blob);
    void persistTrialFeatureData(TRIAL_FEATURE_KEY, blob);
    return blob.assessments;
  }
  demoCache = blob;
  writeLocal(blob);
  return blob.assessments;
}

export function mutateAddAssessment(input) {
  const row = normalizeAssessment({
    ...input,
    id: newId(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const next = [row, ...listAssessments()];
  persistAssessments(next);
  return row;
}

export function mutateUpdateAssessment(id, patch) {
  const list = listAssessments();
  const idx = list.findIndex((a) => a.id === id);
  if (idx < 0) return null;
  const row = normalizeAssessment({
    ...list[idx],
    ...patch,
    id,
    timeline: { ...list[idx].timeline, ...(patch.timeline || {}) },
    resources: { ...list[idx].resources, ...(patch.resources || {}) },
    questions: { ...list[idx].questions, ...(patch.questions || {}) },
    updatedAt: new Date().toISOString(),
  });
  const next = list.slice();
  next[idx] = row;
  persistAssessments(next);
  return row;
}

export function mutateDeleteAssessment(id) {
  const next = listAssessments().filter((a) => a.id !== id);
  persistAssessments(next);
  return true;
}

export async function hydrateGoNoGoFromServer() {
  if (!canUseTrialFeatures()) return listAssessments();
  try {
    const data = await loadTrialFeatureData(TRIAL_FEATURE_KEY, EMPTY);
    const blob = normalizeBlob(data || EMPTY);
    writeLocal(blob);
    emitChange();
    return blob.assessments;
  } catch {
    return listAssessments();
  }
}

export function subscribeGoNoGo(handler) {
  const onCustom = () => handler();
  const onStorage = (e) => {
    if (isScopedStorageEventKey(e.key, BASE_KEY)) handler();
  };
  window.addEventListener(GO_NO_GO_CHANGED_EVENT, onCustom);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(GO_NO_GO_CHANGED_EVENT, onCustom);
    window.removeEventListener("storage", onStorage);
  };
}
