import { canAccess } from "../../../services/entitlements.js";
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiDownload, FiLayout, FiZap, FiFileText } from "react-icons/fi";
import { useLocalization } from "../../../hooks/useLocalization";
import { generateSlideDeck, draftWinSlideAi } from "../../../services/api.js";
import { COMPETITORS } from "../data/competitiveIntelligenceSamples";
import { buildWinSlideDeckContent, defaultWinSlideFromPursuit } from "../data/winSlideTemplates";
import { getWinLossRecords, hydrateWinLossFromBackend } from "../services/winLossStorage";
import {
  loadWinSlideDraft,
  saveWinSlideDraft,
  hydrateWinSlideFromBackend,
  emptyWinSlideDraft,
} from "../services/winSlideStorage";
import { useProposalIssuer } from "./ProposalIssuerContext";
import { isTrialUserSession } from "../../rfp-collaboration/useTrialCollabT.js";
import {
  hydrateSourceDocsCatalog,
  buildSourceDocsAiContext,
  listTrialSourceDocs,
} from "../services/sourceDocsCatalog.js";

function applyDraftToState(draft, setters) {
  const d = draft || emptyWinSlideDraft();
  setters.setPursuitId(d.pursuitId || "");
  setters.setCompetitorIds(Array.isArray(d.competitorIds) ? d.competitorIds : []);
  setters.setOutcome(d.outcome || "");
  setters.setPov(d.pov || "");
  setters.setTesting(d.testing || "");
  setters.setWhyUs(d.whyUs || "");
  setters.setWhyThem(d.whyThem || "");
}

export default function WinSlidePage() {
  const { t } = useTranslation("common");
  const { isRTLMode } = useLocalization();
  const { issuer } = useProposalIssuer();
  const trial = isTrialUserSession();
  const [pursuits, setPursuits] = useState(() => (trial ? [] : getWinLossRecords()));
  const draft = trial ? null : loadWinSlideDraft();

  const [pursuitId, setPursuitId] = useState(draft?.pursuitId || (trial ? "" : pursuits[0]?.id) || "");
  const [competitorIds, setCompetitorIds] = useState(
    draft?.competitorIds || (trial ? [] : ["accenture", "dxc"])
  );
  const [outcome, setOutcome] = useState(draft?.outcome || (trial ? "" : pursuits[0]?.outcome || "won"));
  const [pov, setPov] = useState(draft?.pov || "");
  const [testing, setTesting] = useState(draft?.testing || "");
  const [whyUs, setWhyUs] = useState(draft?.whyUs || "");
  const [whyThem, setWhyThem] = useState(draft?.whyThem || "");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [seeded, setSeeded] = useState(trial ? true : !!draft?.pov);
  const [customCompetitors, setCustomCompetitors] = useState(
    () => (Array.isArray(draft?.customCompetitors) ? draft.customCompetitors.join(", ") : ""),
  );
  const [sourceDocCount, setSourceDocCount] = useState(0);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");

  useEffect(() => {
    if (!trial) return undefined;
    let cancelled = false;
    (async () => {
      await hydrateSourceDocsCatalog().catch(() => {});
      await hydrateWinLossFromBackend();
      let nextDraft = await hydrateWinSlideFromBackend();
      if (cancelled) return;
      const nextPursuits = getWinLossRecords();
      setPursuits(nextPursuits);
      setSourceDocCount(listTrialSourceDocs().length);
      // No scoring pursuits yet → drop orphaned demo drafts so the tab stays blank.
      if (nextPursuits.length === 0) {
        nextDraft = emptyWinSlideDraft();
        saveWinSlideDraft(nextDraft);
      }
      applyDraftToState(nextDraft, {
        setPursuitId,
        setCompetitorIds,
        setOutcome,
        setPov,
        setTesting,
        setWhyUs,
        setWhyThem,
      });
      if (Array.isArray(nextDraft?.customCompetitors)) {
        setCustomCompetitors(nextDraft.customCompetitors.join(", "));
      }
      setSeeded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [trial]);

  const pursuit = pursuits.find((p) => p.id === pursuitId) || null;
  const selectedCompetitors = trial
    ? String(customCompetitors || "")
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 4)
        .map((name, i) => ({ id: `custom_${i}`, shortName: name, name }))
    : COMPETITORS.filter((c) => competitorIds.includes(c.id));

  useEffect(() => {
    // Demo only: auto-fill template once when a pursuit is available.
    if (trial || seeded || !pursuit) return;
    applyTemplate(pursuit, selectedCompetitors, pursuit.outcome || outcome);
    setSeeded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pursuit?.id, seeded, trial]);

  const applyTemplate = (nextPursuit = pursuit, nextCompetitors = selectedCompetitors, nextOutcome = nextPursuit?.outcome || outcome) => {
    if (!nextPursuit) return;
    const copy = defaultWinSlideFromPursuit(nextPursuit, nextCompetitors);
    setPov(copy.pov);
    setTesting(copy.testing);
    setWhyUs(copy.whyUs.join("\n"));
    setWhyThem(copy.whyThem.join("\n"));
    setOutcome(nextOutcome || "");
    persist({
      pursuitId: nextPursuit?.id,
      competitorIds,
      outcome: nextOutcome || "",
      pov: copy.pov,
      testing: copy.testing,
      whyUs: copy.whyUs.join("\n"),
      whyThem: copy.whyThem.join("\n"),
    });
  };

  const persist = (patch) => {
    saveWinSlideDraft({
      pursuitId,
      competitorIds,
      customCompetitors: trial
        ? String(customCompetitors || "")
            .split(/[,;\n]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined,
      outcome,
      pov,
      testing,
      whyUs,
      whyThem,
      ...patch,
    });
  };

  const runAiDraft = async () => {
    if (!pursuit) return;
    setAiBusy(true);
    setAiError("");
    try {
      const ctx = buildSourceDocsAiContext();
      const result = await draftWinSlideAi({
        pursuit: {
          rfpName: pursuit.rfpName,
          agency: pursuit.agency,
          outcome: pursuit.outcome,
        },
        scoring: {
          debrief: pursuit.debrief,
          factors: pursuit.factors,
          whyWon: pursuit.debrief?.whyWon,
          whyLost: pursuit.debrief?.whyLost,
        },
        competitors: selectedCompetitors.map((c) => c.shortName || c.name),
        sourceDocs: ctx,
        outcome: outcome || pursuit.outcome,
      });
      if (result.pov) setPov(result.pov);
      if (result.testing) setTesting(result.testing);
      if (result.whyUs?.length) setWhyUs(result.whyUs.join("\n"));
      if (result.whyThem?.length) setWhyThem(result.whyThem.join("\n"));
      if (result.competitors?.length && trial) {
        const joined = result.competitors.join(", ");
        setCustomCompetitors(joined);
        persist({
          pov: result.pov,
          testing: result.testing,
          whyUs: (result.whyUs || []).join("\n"),
          whyThem: (result.whyThem || []).join("\n"),
          customCompetitors: result.competitors,
          outcome: result.outcomeHint || outcome,
        });
      } else {
        persist({
          pov: result.pov,
          testing: result.testing,
          whyUs: (result.whyUs || []).join("\n"),
          whyThem: (result.whyThem || []).join("\n"),
          outcome: result.outcomeHint || outcome,
        });
      }
      if (result.outcomeHint) setOutcome(result.outcomeHint);
    } catch (err) {
      setAiError(err?.response?.data?.error || err?.message || "Sage AI draft failed");
    } finally {
      setAiBusy(false);
    }
  };

  const lines = (text) =>
    String(text || "")
      .split(/\n/)
      .map((l) => l.replace(/^[-*•]\s*/, "").trim())
      .filter(Boolean);

  const againstLabel =
    selectedCompetitors.length > 0
      ? selectedCompetitors.map((c) => c.shortName).join(" · ")
      : t("proposalManagerWinSlide.theField");

  const downloadDeck = async () => {
    setExportError("");
    setExporting(true);
    try {
      const content = buildWinSlideDeckContent({
        pursuit,
        outcome,
        competitors: selectedCompetitors,
        pov,
        testing,
        whyUs: lines(whyUs),
        whyThem: lines(whyThem),
      });
      const question =
        outcome === "won"
          ? `Win slide — Won against ${againstLabel}`
          : outcome === "lost"
            ? `Win slide — Lost against ${againstLabel}`
            : `Win slide — Competing against ${againstLabel}`;
      const { blob, filename } = await generateSlideDeck({
        question,
        content,
        issuerName: issuer?.name || pursuit?.agency || "",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || "juno-win-slide.pptx";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err?.message || t("proposalManagerWinSlide.exportError"));
    } finally {
      setExporting(false);
    }
  };

  const toggleCompetitor = (id) => {
    setCompetitorIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 4 ? prev : [...prev, id];
      persist({ competitorIds: next });
      return next;
    });
  };

  const dir = isRTLMode ? "rtl" : "ltr";

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 p-4 md:p-6 lg:p-8" dir={dir}>
      <div className="mx-auto max-w-7xl space-y-6">
        <header
          className="flex flex-wrap items-start justify-between gap-3"
          data-tour="1"
          data-tour-title-en="Win Slide"
          data-tour-title-ar="شريحة الفوز"
          data-tour-content-en="Build a concise post-selection narrative for leadership and capture teams."
          data-tour-content-ar="ابنِ سردًا موجزًا بعد الاختيار للقيادة وفرق الاستحواذ."
          data-tour-position="bottom"
        >
          <div>
            <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400">
              <FiLayout className="h-5 w-5" />
              <span className="text-xs font-semibold uppercase tracking-wide">{t("proposalManagerWinSlide.eyebrow")}</span>
            </div>
            <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white md:text-3xl">
              {t("proposalManagerWinSlide.title")}
            </h1>
          </div>
          <div
            className="flex flex-wrap gap-2"
            data-tour="2"
            data-tour-title-en="POV & competitors"
            data-tour-title-ar="وجهة النظر والمنافسون"
            data-tour-content-en="Document proof, differentiators, and competitive framing for the win or loss."
            data-tour-content-ar="وثّق الإثبات والمميزات والإطار التنافسي للفوز أو الخسارة."
            data-tour-position="left"
          >
            {trial ? (
              <button
                type="button"
                onClick={runAiDraft}
                disabled={aiBusy || !pursuit}
                className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 disabled:opacity-50 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-100"
              >
                <FiZap className="h-4 w-4" />
                {aiBusy
                  ? t("proposalManagerWinSlide.aiDrafting", { defaultValue: "Drafting…" })
                  : t("proposalManagerWinSlide.aiDraft", { defaultValue: "Sage AI draft from Scoring + Source Docs" })}
              </button>
            ) : null}
            <button
              type="button"
              onClick={downloadDeck}
              disabled={exporting || !canAccess("exportPptx")}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              <FiDownload className="h-4 w-4" />
              {exporting ? t("proposalManagerWinSlide.exporting") : t("proposalManagerWinSlide.exportPptx")}
            </button>
          </div>
        </header>
        {exportError ? <p className="text-sm text-rose-600">{exportError}</p> : null}
        {aiError ? <p className="text-sm text-rose-600">{aiError}</p> : null}
        {trial && sourceDocCount > 0 ? (
          <p className="flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400">
            <FiFileText className="h-3.5 w-3.5" />
            {t("proposalManagerWinSlide.sourceDocsContext", {
              count: sourceDocCount,
              defaultValue: "{{count}} Source Docs feeding Sage AI draft context",
            })}
          </p>
        ) : null}

        <section className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t("proposalManagerWinSlide.pursuit")}
              </label>
              <select
                value={pursuitId}
                onChange={(e) => {
                  const id = e.target.value;
                  setPursuitId(id);
                  const next = pursuits.find((p) => p.id === id);
                  persist({ pursuitId: id, outcome: next?.outcome || outcome });
                  if (next) {
                    setOutcome(next.outcome || outcome || "");
                    // Demo auto-fills; trial stays blank until "Fill from scoring template".
                    if (!trial) applyTemplate(next, selectedCompetitors, next.outcome);
                  }
                }}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="">{t("proposalManagerWinSlide.pursuitPlaceholder")}</option>
                {pursuits.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.rfpName} ({p.outcome})
                  </option>
                ))}
              </select>
              {trial && pursuits.length === 0 ? (
                <p className="mt-2 text-[11px] text-slate-400">{t("proposalManagerWinSlide.noPursuits")}</p>
              ) : null}
              <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t("proposalManagerWinSlide.postSelection")}
              </label>
              <div className="mt-1 flex gap-1">
                {["won", "lost", "pending"].map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setOutcome(key);
                      persist({ outcome: key });
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      outcome === key ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "bg-slate-100 text-slate-600 dark:bg-slate-800"
                    }`}
                  >
                    {t(`proposalManagerWinSlide.outcome.${key}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t("proposalManagerWinSlide.against")}
              </h2>
              <p className="mt-1 text-[11px] text-slate-400">{t("proposalManagerWinSlide.againstHint")}</p>
              {trial ? (
                <input
                  value={customCompetitors}
                  onChange={(e) => {
                    setCustomCompetitors(e.target.value);
                    persist({
                      customCompetitors: e.target.value
                        .split(/[,;\n]/)
                        .map((s) => s.trim())
                        .filter(Boolean),
                    });
                  }}
                  placeholder={t("proposalManagerWinSlide.customCompetitorsPlaceholder", {
                    defaultValue: "Competitor A, Competitor B",
                  })}
                  className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              ) : (
                <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
                  {COMPETITORS.map((c) => (
                    <li key={c.id}>
                      <label className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/60">
                        <input type="checkbox" checked={competitorIds.includes(c.id)} onChange={() => toggleCompetitor(c.id)} />
                        <span>
                          <span className="font-medium text-slate-800 dark:text-white">{c.shortName}</span>
                          <span className="block text-[11px] text-slate-500">{c.segment}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="lg:col-span-8 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <label className="text-xs font-semibold uppercase text-slate-500">{t("proposalManagerWinSlide.pov")}</label>
              <textarea
                value={pov}
                onChange={(e) => {
                  setPov(e.target.value);
                  persist({ pov: e.target.value });
                }}
                rows={3}
                placeholder={trial ? t("proposalManagerWinSlide.povPlaceholder") : undefined}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <label className="mt-3 block text-xs font-semibold uppercase text-slate-500">{t("proposalManagerWinSlide.testing")}</label>
              <textarea
                value={testing}
                onChange={(e) => {
                  setTesting(e.target.value);
                  persist({ testing: e.target.value });
                }}
                rows={2}
                placeholder={trial ? t("proposalManagerWinSlide.testingPlaceholder") : undefined}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold uppercase text-emerald-700">{t("proposalManagerWinSlide.whyUs")}</label>
                  <textarea
                    value={whyUs}
                    onChange={(e) => {
                      setWhyUs(e.target.value);
                      persist({ whyUs: e.target.value });
                    }}
                    rows={5}
                    placeholder={trial ? t("proposalManagerWinSlide.whyUsPlaceholder") : undefined}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase text-rose-700">{t("proposalManagerWinSlide.whyThem")}</label>
                  <textarea
                    value={whyThem}
                    onChange={(e) => {
                      setWhyThem(e.target.value);
                      persist({ whyThem: e.target.value });
                    }}
                    rows={5}
                    placeholder={trial ? t("proposalManagerWinSlide.whyThemPlaceholder") : undefined}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-800 shadow-lg">
              <div className="aspect-video bg-[#1E3A5F] text-white">
                <div className="flex h-full flex-col p-6 md:p-8">
                  <div className="flex items-start justify-end gap-3 text-[10px] uppercase tracking-[0.16em] text-teal-300">
                    <span>{t("proposalManagerWinSlide.slideKicker")}</span>
                  </div>
                  <h2 className="mt-2 text-xl font-semibold md:text-2xl">
                    {pursuit?.rfpName || t("proposalManagerWinSlide.title")}
                  </h2>
                  <p className="mt-1 text-sm text-blue-100">
                    {outcome === "won"
                      ? t("proposalManagerWinSlide.wonAgainst", { names: againstLabel })
                      : outcome === "lost"
                        ? t("proposalManagerWinSlide.lostAgainst", { names: againstLabel })
                        : t("proposalManagerWinSlide.competingAgainst", { names: againstLabel })}
                  </p>
                  <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-slate-100 md:text-sm">{pov}</p>
                  <div className="mt-4 grid min-h-0 flex-1 grid-cols-2 gap-3">
                    <div className="rounded-lg bg-white/10 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-300">{t("proposalManagerWinSlide.whyUs")}</p>
                      <ul className="mt-2 space-y-1 text-[11px] leading-snug text-slate-100">
                        {lines(whyUs).slice(0, 4).map((l) => (
                          <li key={l}>• {l}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-lg bg-white/10 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-rose-300">{t("proposalManagerWinSlide.whyThem")}</p>
                      <ul className="mt-2 space-y-1 text-[11px] leading-snug text-slate-100">
                        {lines(whyThem).slice(0, 4).map((l) => (
                          <li key={l}>• {l}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <p className="mt-3 line-clamp-2 text-[11px] text-teal-100">{testing}</p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
