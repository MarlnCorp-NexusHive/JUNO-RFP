import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiPlus, FiTrash2 } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { isTrialUserSession } from "../../rfp-collaboration/useTrialCollabT.js";
import {
  GRANARY_BTN_PRIMARY,
  GRANARY_BTN_SECONDARY,
  GRANARY_CARD,
  GRANARY_CARD_ACTIVE,
  GRANARY_INPUT,
  GRANARY_PANEL,
} from "../../../styles/granarySurfaces.js";
import {
  DECISION,
  PILLARS,
  RATING_SCALE,
  THRESHOLDS,
  computeGoNoGoScore,
  hydrateGoNoGoFromServer,
  listAssessments,
  mutateAddAssessment,
  mutateDeleteAssessment,
  mutateUpdateAssessment,
  resetDemoCache,
  subscribeGoNoGo,
  suggestQuestionsRating,
  suggestTimelineRating,
} from "../services/goNoGoStore.js";

function emptyForm() {
  return {
    name: "",
    buyer: "",
    solicitationType: "rfp",
    deadline: "",
    timeline: { rating: 3, notes: "", daysAvailable: "" },
    resources: { rating: 3, notes: "", writersAvailable: "" },
    questions: {
      rating: 3,
      notes: "",
      totalQuestions: "",
      answerableQuestions: "",
    },
    rationale: "",
    decisionOverride: "",
  };
}

function decisionStyles(decision) {
  if (decision === DECISION.GO) {
    return {
      badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
      ring: "ring-emerald-500/30",
      bar: "bg-emerald-500",
    };
  }
  if (decision === DECISION.CONDITIONAL) {
    return {
      badge: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
      ring: "ring-amber-500/30",
      bar: "bg-amber-500",
    };
  }
  return {
    badge: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200",
    ring: "ring-rose-500/30",
    bar: "bg-rose-500",
  };
}

function decisionLabel(decision, t) {
  if (decision === DECISION.GO) return t("proposalManagerScoring.goNoGo.go", { defaultValue: "Go" });
  if (decision === DECISION.CONDITIONAL) {
    return t("proposalManagerScoring.goNoGo.conditional", { defaultValue: "Conditional" });
  }
  return t("proposalManagerScoring.goNoGo.noGo", { defaultValue: "No-Go" });
}

function ScoreGauge({ pct, decision, t }) {
  const styles = decisionStyles(decision);
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  return (
    <div className={`flex flex-col items-center justify-center rounded-[10px] p-6 ring-1 ${styles.ring}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {t("proposalManagerScoring.goNoGo.scoreLabel", { defaultValue: "Qualification score" })}
      </p>
      <p className="mt-2 text-5xl font-bold tabular-nums text-slate-900 dark:text-white">
        {clamped}
        <span className="text-2xl font-semibold text-slate-500">%</span>
      </p>
      <span className={`mt-3 rounded-md px-3 py-1 text-sm font-bold uppercase tracking-wide ${styles.badge}`}>
        {decisionLabel(decision, t)}
      </span>
      <div className="mt-4 h-2 w-full max-w-[220px] overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
        <div className={`h-full ${styles.bar}`} style={{ width: `${clamped}%` }} />
      </div>
      <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
        {t("proposalManagerScoring.goNoGo.thresholds", {
          defaultValue: "Go ≥ {{go}}% · Conditional ≥ {{cond}}% · else No-Go",
          go: THRESHOLDS.go,
          cond: THRESHOLDS.conditional,
        })}
      </p>
    </div>
  );
}

function PillarCard({ pillar, value, onChange, t, previewPct }) {
  return (
    <div className={`${GRANARY_CARD} p-4`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{pillar.label}</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{pillar.question}</p>
        </div>
        <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600 dark:bg-slate-700 dark:text-slate-300">
          {pillar.weight}%
        </span>
      </div>
      <label className="mt-4 block text-xs font-semibold text-slate-600 dark:text-slate-300">
        {t("proposalManagerScoring.goNoGo.rating", { defaultValue: "Rating" })}
        <select
          className={`${GRANARY_INPUT} mt-1`}
          value={value.rating || 3}
          onChange={(e) => onChange({ ...value, rating: Number(e.target.value) })}
        >
          {RATING_SCALE.map((r) => (
            <option key={r.value} value={r.value}>
              {r.value} · {r.label}
            </option>
          ))}
        </select>
      </label>
      {pillar.id === "timeline" ? (
        <label className="mt-3 block text-xs font-semibold text-slate-600 dark:text-slate-300">
          {t("proposalManagerScoring.goNoGo.daysAvailable", { defaultValue: "Days until response due" })}
          <input
            type="number"
            min={0}
            className={`${GRANARY_INPUT} mt-1`}
            value={value.daysAvailable ?? ""}
            onChange={(e) => onChange({ ...value, daysAvailable: e.target.value })}
            placeholder="e.g. 14"
          />
        </label>
      ) : null}
      {pillar.id === "resources" ? (
        <label className="mt-3 block text-xs font-semibold text-slate-600 dark:text-slate-300">
          {t("proposalManagerScoring.goNoGo.writersAvailable", { defaultValue: "Writers / SMEs available" })}
          <input
            type="number"
            min={0}
            className={`${GRANARY_INPUT} mt-1`}
            value={value.writersAvailable ?? ""}
            onChange={(e) => onChange({ ...value, writersAvailable: e.target.value })}
            placeholder="e.g. 3"
          />
        </label>
      ) : null}
      {pillar.id === "questions" ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t("proposalManagerScoring.goNoGo.totalQuestions", { defaultValue: "Questions in RFP" })}
            <input
              type="number"
              min={0}
              className={`${GRANARY_INPUT} mt-1`}
              value={value.totalQuestions ?? ""}
              onChange={(e) => onChange({ ...value, totalQuestions: e.target.value })}
            />
          </label>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t("proposalManagerScoring.goNoGo.answerable", { defaultValue: "We can answer well" })}
            <input
              type="number"
              min={0}
              className={`${GRANARY_INPUT} mt-1`}
              value={value.answerableQuestions ?? ""}
              onChange={(e) => onChange({ ...value, answerableQuestions: e.target.value })}
            />
          </label>
        </div>
      ) : null}
      <label className="mt-3 block text-xs font-semibold text-slate-600 dark:text-slate-300">
        {t("proposalManagerScoring.goNoGo.evidence", { defaultValue: "Evidence / notes" })}
        <textarea
          rows={2}
          className={`${GRANARY_INPUT} mt-1`}
          value={value.notes || ""}
          onChange={(e) => onChange({ ...value, notes: e.target.value })}
          placeholder={t("proposalManagerScoring.goNoGo.evidencePlaceholder", {
            defaultValue: "One line of evidence for this rating",
          })}
        />
      </label>
      <p className="mt-2 text-right text-xs tabular-nums text-slate-500">
        {t("proposalManagerScoring.goNoGo.pillarScore", {
          defaultValue: "Pillar score {{pct}}%",
          pct: previewPct,
        })}
      </p>
    </div>
  );
}

export default function GoNoGoScoringPanel() {
  const { t } = useTranslation();
  const isTrial = isTrialUserSession();
  const [assessments, setAssessments] = useState(() => listAssessments());
  const [selectedId, setSelectedId] = useState(() => listAssessments()[0]?.id || "");
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(isTrial);

  const refresh = useCallback(() => {
    const list = listAssessments();
    setAssessments(list);
    setSelectedId((prev) => (list.some((a) => a.id === prev) ? prev : list[0]?.id || ""));
  }, []);

  useEffect(() => {
    const unsub = subscribeGoNoGo(refresh);
    return unsub;
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (isTrial) {
        await hydrateGoNoGoFromServer();
        if (!cancelled) {
          refresh();
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isTrial, refresh]);

  const selected = useMemo(
    () => assessments.find((a) => a.id === selectedId) || null,
    [assessments, selectedId],
  );

  const livePreview = useMemo(() => {
    const source = creating
      ? form
      : selected || form;
    return computeGoNoGoScore(source);
  }, [creating, form, selected]);

  const setPillar = (id, next) => {
    setForm((f) => ({ ...f, [id]: next }));
  };

  const applyTimelineSuggest = () => {
    const days =
      form.timeline.daysAvailable !== "" && form.timeline.daysAvailable != null
        ? Number(form.timeline.daysAvailable)
        : null;
    const sug = suggestTimelineRating(days, form.solicitationType);
    if (sug) setPillar("timeline", { ...form.timeline, rating: sug });
  };

  const applyQuestionsSuggest = () => {
    const sug = suggestQuestionsRating(form.questions.answerableQuestions, form.questions.totalQuestions);
    if (sug) setPillar("questions", { ...form.questions, rating: sug });
  };

  const startCreate = () => {
    setCreating(true);
    setForm(emptyForm());
    setSelectedId("");
  };

  const startEdit = (row) => {
    setCreating(false);
    setSelectedId(row.id);
    setForm({
      name: row.name || "",
      buyer: row.buyer || "",
      solicitationType: row.solicitationType || "rfp",
      deadline: row.deadline || "",
      timeline: {
        rating: row.timeline?.rating || 3,
        notes: row.timeline?.notes || "",
        daysAvailable: row.timeline?.daysAvailable ?? "",
      },
      resources: {
        rating: row.resources?.rating || 3,
        notes: row.resources?.notes || "",
        writersAvailable: row.resources?.writersAvailable ?? "",
      },
      questions: {
        rating: row.questions?.rating || 3,
        notes: row.questions?.notes || "",
        totalQuestions: row.questions?.totalQuestions ?? "",
        answerableQuestions: row.questions?.answerableQuestions ?? "",
      },
      rationale: row.rationale || "",
      decisionOverride: row.decisionOverride || "",
    });
  };

  useEffect(() => {
    if (!creating && selected) startEdit(selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const onSave = (e) => {
    e.preventDefault();
    const payload = {
      ...form,
      decisionOverride: form.decisionOverride || null,
    };
    if (creating || !selectedId) {
      const row = mutateAddAssessment(payload);
      setCreating(false);
      setSelectedId(row.id);
    } else {
      mutateUpdateAssessment(selectedId, payload);
    }
    refresh();
  };

  const onDelete = () => {
    if (!selectedId) return;
    if (!window.confirm(t("proposalManagerScoring.goNoGo.confirmDelete", { defaultValue: "Delete this assessment?" }))) {
      return;
    }
    mutateDeleteAssessment(selectedId);
    setCreating(false);
    refresh();
  };

  const onResetDemo = () => {
    resetDemoCache();
    refresh();
  };

  if (loading) {
    return (
      <div className={`${GRANARY_PANEL} text-sm text-slate-500`}>
        {t("proposalManagerScoring.goNoGo.loading", { defaultValue: "Loading Go / No-Go assessments…" })}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#3D4F66] dark:text-[#8FA3B8]">
            {t("proposalManagerScoring.goNoGo.eyebrow", { defaultValue: "Bid qualification" })}
          </p>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            {t("proposalManagerScoring.goNoGo.title", { defaultValue: "Go / No-Go scoring" })}
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
            {t("proposalManagerScoring.goNoGo.subtitle", {
              defaultValue:
                "Score each opportunity on response timeline, resources available, and fit to the questions in the RFI/RFP — then get a clear Go, Conditional, or No-Go.",
            })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isTrial ? (
            <button type="button" className={GRANARY_BTN_SECONDARY} onClick={onResetDemo}>
              {t("proposalManagerScoring.goNoGo.resetDemo", { defaultValue: "Reset demo data" })}
            </button>
          ) : null}
          <button type="button" className={GRANARY_BTN_PRIMARY} onClick={startCreate}>
            <FiPlus /> {t("proposalManagerScoring.goNoGo.new", { defaultValue: "New assessment" })}
          </button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
        <aside className={`${GRANARY_PANEL} space-y-2 self-start`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {t("proposalManagerScoring.goNoGo.assessments", { defaultValue: "Assessments" })}
            <span className="ml-2 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] tabular-nums text-slate-600 dark:bg-slate-700 dark:text-slate-300">
              {assessments.length}
            </span>
          </p>
          {assessments.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              {t("proposalManagerScoring.goNoGo.empty", {
                defaultValue: "No assessments yet. Create one to score an RFI or RFP.",
              })}
            </p>
          ) : (
            <ul className="space-y-2">
              {assessments.map((a) => {
                const styles = decisionStyles(a.decision);
                const active = !creating && a.id === selectedId;
                return (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setCreating(false);
                        setSelectedId(a.id);
                      }}
                      className={`w-full rounded-[10px] border px-3 py-2.5 text-left transition ${
                        active
                          ? `${GRANARY_CARD_ACTIVE}`
                          : "border-transparent hover:border-[#D8E0EA] hover:bg-slate-50 dark:hover:border-[#2A3548] dark:hover:bg-slate-800/40"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 flex-1 text-sm font-semibold text-slate-900 dark:text-white">
                          {a.name}
                        </span>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${styles.badge}`}>
                          {decisionLabel(a.decision, t)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="truncate">{a.buyer || a.solicitationType.toUpperCase()}</span>
                        <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                          {a.scorePct}%
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        <form onSubmit={onSave} className="space-y-4">
          <div className={`${GRANARY_PANEL} grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]`}>
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 sm:col-span-2">
                  {t("proposalManagerScoring.goNoGo.opportunityName", { defaultValue: "Opportunity name" })} *
                  <input
                    required
                    className={`${GRANARY_INPUT} mt-1`}
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. County Benefits Portal RFP"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t("proposalManagerScoring.goNoGo.buyer", { defaultValue: "Buyer / agency" })}
                  <input
                    className={`${GRANARY_INPUT} mt-1`}
                    value={form.buyer}
                    onChange={(e) => setForm((f) => ({ ...f, buyer: e.target.value }))}
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t("proposalManagerScoring.goNoGo.solicitationType", { defaultValue: "Solicitation type" })}
                  <select
                    className={`${GRANARY_INPUT} mt-1`}
                    value={form.solicitationType}
                    onChange={(e) => setForm((f) => ({ ...f, solicitationType: e.target.value }))}
                  >
                    <option value="rfp">RFP</option>
                    <option value="rfi">RFI</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t("proposalManagerScoring.goNoGo.deadline", { defaultValue: "Response deadline" })}
                  <input
                    type="date"
                    className={`${GRANARY_INPUT} mt-1`}
                    value={form.deadline}
                    onChange={(e) => {
                      const deadline = e.target.value;
                      setForm((f) => {
                        let daysAvailable = f.timeline.daysAvailable;
                        if (deadline) {
                          const today = new Date();
                          const due = new Date(`${deadline}T12:00:00`);
                          const days = Math.round((due - today) / 86400000);
                          daysAvailable = Number.isFinite(days) ? days : daysAvailable;
                        }
                        return {
                          ...f,
                          deadline,
                          timeline: { ...f.timeline, daysAvailable },
                        };
                      });
                    }}
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t("proposalManagerScoring.goNoGo.override", { defaultValue: "Decision override (optional)" })}
                  <select
                    className={`${GRANARY_INPUT} mt-1`}
                    value={form.decisionOverride || ""}
                    onChange={(e) => setForm((f) => ({ ...f, decisionOverride: e.target.value }))}
                  >
                    <option value="">
                      {t("proposalManagerScoring.goNoGo.useScore", { defaultValue: "Use computed score" })}
                    </option>
                    <option value="go">Go</option>
                    <option value="conditional">Conditional</option>
                    <option value="no-go">No-Go</option>
                  </select>
                </label>
              </div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t("proposalManagerScoring.goNoGo.rationale", { defaultValue: "Decision rationale" })}
                <textarea
                  rows={2}
                  className={`${GRANARY_INPUT} mt-1`}
                  value={form.rationale}
                  onChange={(e) => setForm((f) => ({ ...f, rationale: e.target.value }))}
                  placeholder={t("proposalManagerScoring.goNoGo.rationalePlaceholder", {
                    defaultValue: "Why pursue or pass — named conditions if Conditional",
                  })}
                />
              </label>
            </div>
            <ScoreGauge pct={livePreview.pct} decision={livePreview.decision} t={t} />
          </div>

          {livePreview.gated && !form.decisionOverride ? (
            <div className="rounded-[10px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
              {livePreview.hardGateReason ||
                t("proposalManagerScoring.goNoGo.hardGate", {
                  defaultValue: "Hard gate: timeline or resources rated Critical forces No-Go.",
                })}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button type="button" className={GRANARY_BTN_SECONDARY} onClick={applyTimelineSuggest}>
              {t("proposalManagerScoring.goNoGo.suggestTimeline", {
                defaultValue: "Suggest timeline from days",
              })}
            </button>
            <button type="button" className={GRANARY_BTN_SECONDARY} onClick={applyQuestionsSuggest}>
              {t("proposalManagerScoring.goNoGo.suggestQuestions", {
                defaultValue: "Suggest questions from coverage",
              })}
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {PILLARS.map((pillar) => {
              const preview = livePreview.pillars.find((p) => p.id === pillar.id);
              return (
                <PillarCard
                  key={pillar.id}
                  pillar={pillar}
                  value={form[pillar.id]}
                  onChange={(next) => setPillar(pillar.id, next)}
                  t={t}
                  previewPct={preview?.pct ?? 0}
                />
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              <button type="submit" className={GRANARY_BTN_PRIMARY}>
                {creating
                  ? t("proposalManagerScoring.goNoGo.saveNew", { defaultValue: "Save assessment" })
                  : t("proposalManagerScoring.goNoGo.save", { defaultValue: "Save changes" })}
              </button>
              {creating ? (
                <button
                  type="button"
                  className={GRANARY_BTN_SECONDARY}
                  onClick={() => {
                    setCreating(false);
                    if (assessments[0]) startEdit(assessments[0]);
                  }}
                >
                  {t("proposalManagerScoring.goNoGo.cancel", { defaultValue: "Cancel" })}
                </button>
              ) : null}
            </div>
            {!creating && selectedId ? (
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex items-center gap-2 rounded-[10px] px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/30"
              >
                <FiTrash2 /> {t("proposalManagerScoring.goNoGo.delete", { defaultValue: "Delete" })}
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </div>
  );
}
