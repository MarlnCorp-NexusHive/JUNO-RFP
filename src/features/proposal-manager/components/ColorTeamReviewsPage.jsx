import { canAccess } from "../../../services/entitlements.js";
import { getTrialSession } from "../../../services/trialAuthSession.js";
import { normalizeRole } from "../../../../juno-backend/planPolicy.js";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiCheck, FiDownload, FiLock, FiPlus, FiUnlock } from "react-icons/fi";
import { useLocalization } from "../../../hooks/useLocalization.jsx";
import { parseLocalStorageJson } from "../../../utils/safeStorage.js";
import { isProjectTeamName } from "../../../utils/projectTeam.js";
import { isTrialUserSession } from "../../rfp-collaboration/useTrialCollabT.js";
import {
  GRANARY_BTN_PRIMARY,
  GRANARY_BTN_SECONDARY,
  GRANARY_CARD,
  GRANARY_CARD_SOFT,
  GRANARY_INPUT,
  GRANARY_PANEL,
} from "../../../styles/granarySurfaces.js";
import {
  COLOR_GATES,
  GATE_BY_ID,
  SCORE_SCALE,
  buildSubmissionPacket,
  canApprovePursuit,
  canCompleteRedGate,
  computeWeightedRedScore,
  countOpenFindings,
  countOpenMajors,
  currentGate,
  getDemoCache,
  getSignOffChecks,
  hydrateColorReviewsFromServer,
  listFindings,
  listPursuits,
  mutateAddFinding,
  mutateAddPursuit,
  mutateApprove,
  mutateChecklist,
  mutateCompleteGate,
  mutateScore,
  mutateStartGate,
  mutateUpdateFinding,
  mutateUpdateTeam,
  mutateWithdraw,
  resetDemoCache,
  subscribeColorReviews,
} from "../services/colorReviewsStore.js";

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

function pmText(en, ar, isAr) {
  return isAr ? ar : en;
}

function statusLabel(status, isAr) {
  const map = {
    scheduled: pmText("Scheduled", "مجدول", isAr),
    active: pmText("In progress", "قيد التنفيذ", isAr),
    done: pmText("Complete", "مكتمل", isAr),
    skipped: pmText("Skipped", "تم التخطي", isAr),
  };
  return map[status] || status;
}

function typeLabel(type, isAr) {
  if (type === "rfp") return pmText("RFP response", "رد على طلب عرض", isAr);
  if (type === "rfi") return pmText("RFI response", "رد على طلب معلومات", isAr);
  if (type === "tender") return pmText("Tender", "مناقصة", isAr);
  return pmText("Grant application", "طلب منحة", isAr);
}

function sevLabel(sev, isAr) {
  if (sev === "major") return pmText("Major", "رئيسي", isAr);
  if (sev === "info") return pmText("Info", "معلومة", isAr);
  return pmText("Minor", "ثانوي", isAr);
}

function scoreLabel(value) {
  const hit = SCORE_SCALE.find((s) => s.value === Number(value));
  return hit ? `${hit.value} · ${hit.label}` : "—";
}

const BLUE_CHECKS = [
  ["winThemes", "Win themes agreed", "تم الاتفاق على موضوعات الفوز"],
  ["competitors", "Competitive picture reviewed", "تمت مراجعة الصورة التنافسية"],
  ["solutionShape", "Solution shape decided", "تم تحديد شكل الحل"],
  ["writersAssigned", "Writers assigned per section", "تم تعيين الكتّاب لكل قسم"],
];

const PINK_CHECKS = [
  ["structureMapped", "Structure maps to instructions", "الهيكل يطابق التعليمات"],
  ["requirementsCovered", "Every requirement has a home", "كل متطلب له موضع"],
  ["winThemesVisible", "Win themes visible in narrative", "موضوعات الفوز ظاهرة في السرد"],
];

const GREEN_CHECKS = [
  ["priceAssumptions", "Cost assumptions documented", "افتراضات التكلفة موثقة"],
  ["riskProvisions", "Risk provisions reviewed", "بنود المخاطر مراجعة"],
  ["techAligned", "Price aligned to technical solution", "السعر متوافق مع الحل التقني"],
  ["priceApproved", "Price position approved", "تم اعتماد موقف السعر"],
];

const GOLD_CHECKS = [
  ["majorsClosed", "All major findings closed", "أُغلقت كل الملاحظات الرئيسية"],
  ["matrixComplete", "Compliance matrix verified", "تم التحقق من مصفوفة الامتثال"],
  ["priceApproved", "Price confirmed for submission", "تم تأكيد السعر للتقديم"],
  ["formsAttached", "Required forms attached", "النماذج المطلوبة مرفقة"],
];

const SIGN_OFF_LABELS = {
  allGatesComplete: ["All color gates complete or skipped", "كل بوابات الألوان مكتملة أو متخطاة"],
  noOpenMajors: ["No open major findings", "لا توجد ملاحظات رئيسية مفتوحة"],
  approverSet: ["Approver assigned", "تم تعيين المعتمد"],
  matrixMapped: ["Criteria mapped to sections", "المعايير مربوطة بالأقسام"],
  priceGate: ["Green / price gate satisfied", "بوابة التسعير مستوفاة"],
  goldChecklist: ["Gold verification checklist", "قائمة تحقق الذهب"],
  findingsNoted: ["Open findings (informational)", "ملاحظات مفتوحة (للعلم)"],
};

export default function ColorTeamReviewsPage() {
  const { isRTLMode, isArabic } = useLocalization();
  const isAr = Boolean(isArabic || isRTLMode);
  const trial = isTrialUserSession();
  const demo = isDemoProposalManagerSession();

  const [tick, setTick] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [findingText, setFindingText] = useState("");
  const [findingSec, setFindingSec] = useState("");
  const [findingSev, setFindingSev] = useState("minor");
  const [newName, setNewName] = useState("");
  const [newBuyer, setNewBuyer] = useState("");
  const [newType, setNewType] = useState("grant");
  const [banner, setBanner] = useState("");
  const [deciding, setDeciding] = useState(false);

  const refresh = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (demo) resetDemoCache();
  }, [demo]);

  useEffect(() => {
    if (!trial) return undefined;
    let cancelled = false;
    (async () => {
      await hydrateColorReviewsFromServer().catch(() => {});
      if (!cancelled) refresh();
    })();
    return () => {
      cancelled = true;
    };
  }, [trial, refresh]);

  useEffect(() => {
    const unsub = subscribeColorReviews(() => refresh());
    return unsub;
  }, [refresh]);

  const pursuits = useMemo(() => {
    void tick;
    if (demo) return getDemoCache().pursuits;
    return listPursuits({ demo: false });
  }, [demo, tick]);

  useEffect(() => {
    if (!selectedId && pursuits[0]) setSelectedId(pursuits[0].id);
    if (selectedId && pursuits.length && !pursuits.some((p) => p.id === selectedId)) {
      setSelectedId(pursuits[0]?.id || "");
    }
  }, [pursuits, selectedId]);

  const pursuit = pursuits.find((p) => p.id === selectedId) || null;
  const active = pursuit ? currentGate(pursuit) : null;
  const findings = pursuit ? listFindings(pursuit) : [];
  const openMajors = pursuit ? countOpenMajors(pursuit) : 0;
  const openCount = pursuit ? countOpenFindings(pursuit) : 0;
  const redScore = pursuit ? computeWeightedRedScore(pursuit) : null;
  const signChecks = pursuit ? getSignOffChecks(pursuit) : [];
  const mayApprove = canAccess("approveReviews");
  const actor = getTrialSession()?.user;
  const mayAssign = !trial || (mayApprove && ["proposal manager", "owner", "admin", "administrator"].includes(normalizeRole(actor?.role)));
  const matchesActor = value => Boolean(value && (value === actor?.id || value.trim().toLowerCase() === actor?.email?.toLowerCase()));
  const assigned = !trial || matchesActor(pursuit?.team?.approver);
  const canSign = pursuit && mayApprove && assigned && !deciding && canApprovePursuit(pursuit);
  const canWithdraw = mayApprove && assigned && !deciding &&
    (!trial || matchesActor(pursuit?.approval?.userId || pursuit?.approval?.by));
  const locked = Boolean(deciding || pursuit?.locked || pursuit?.approval);

  const sectionTitle = (secId) =>
    pursuit?.sections.find((s) => s.id === secId)?.title || secId || "—";

  const flash = (msg) => {
    setBanner(msg);
    window.setTimeout(() => setBanner(""), 3200);
  };

  const onStartGate = (gateId) => {
    if (!pursuit || locked) return;
    mutateStartGate(pursuit.id, gateId, { demo });
    refresh();
  };

  const onCompleteGate = (gateId, skip = false) => {
    if (!pursuit || locked) return;
    if (gateId === "red" && !skip && !canCompleteRedGate(pursuit)) {
      flash(
        pmText(
          "Close all major findings before completing Red Team.",
          "أغلق كل الملاحظات الرئيسية قبل إكمال الفريق الأحمر.",
          isAr,
        ),
      );
      return;
    }
    mutateCompleteGate(pursuit.id, gateId, { demo, skip });
    refresh();
  };

  const onToggleCheck = (gateId, key, value) => {
    if (!pursuit || locked) return;
    mutateChecklist(pursuit.id, gateId, { [key]: value }, { demo });
    refresh();
  };

  const onScore = (gateId, sectionId, patch) => {
    if (!pursuit || locked) return;
    mutateScore(pursuit.id, gateId, sectionId, patch, { demo });
    refresh();
  };

  const onAddFinding = () => {
    if (!pursuit || locked || !active) return;
    const text = findingText.trim();
    if (!text) return;
    mutateAddFinding(
      pursuit.id,
      active.k,
      { text, sec: findingSec || pursuit.sections[0]?.id || "", sev: findingSev, by: "reviewer" },
      { demo },
    );
    setFindingText("");
    refresh();
  };

  const onToggleFinding = (itemId, status) => {
    if (!pursuit || locked) return;
    mutateUpdateFinding(pursuit.id, itemId, { status }, { demo });
    refresh();
  };

  const onApprove = async () => {
    if (!pursuit || locked || !canSign) return;
    setDeciding(true);
    try {
      await mutateApprove(pursuit.id, { demo, by: pursuit.team.approver });
      flash(pmText("Approved. Sections are locked and export is enabled.", "تمت الموافقة. الأقسام مقفلة والتصدير مفعّل.", isAr));
      refresh();
    } catch (e) { flash(e.response?.data?.error || e.message); }
    finally { setDeciding(false); }
  };

  const onWithdraw = async () => {
    if (!pursuit?.approval || !canWithdraw) return;
    setDeciding(true);
    try {
      await mutateWithdraw(pursuit.id, { demo });
      flash(pmText("Approval withdrawn.", "تم سحب الموافقة.", isAr));
      refresh();
    } catch (e) { flash(e.response?.data?.error || e.message); }
    finally { setDeciding(false); }
  };

  const onSetApprover = (value) => {
    if (!pursuit || locked || !mayAssign) return;
    mutateUpdateTeam(pursuit.id, { approver: String(value || "").trim() }, { demo });
    refresh();
  };

  const onExportPacket = () => {
    if (!pursuit?.approval) {
      flash(
        pmText(
          "Approver sign-off is required before export.",
          "اعتماد الموقّع مطلوب قبل التصدير.",
          isAr,
        ),
      );
      return;
    }
    const packet = buildSubmissionPacket(pursuit);
    const blob = new Blob([JSON.stringify(packet, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safe = String(pursuit.name || "pursuit")
      .replace(/[^\w\-]+/g, "_")
      .slice(0, 48);
    a.href = url;
    a.download = `${safe || "pursuit"}_color-review-submission.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    flash(pmText("Submission packet downloaded.", "تم تنزيل حزمة التقديم.", isAr));
  };

  const onCreatePursuit = () => {
    const name = newName.trim();
    if (!name) return;
    const sections =
      newType === "rfp"
        ? [
            { id: "s1", title: "Technical approach", owner: "", status: "todo" },
            { id: "s2", title: "Management", owner: "", status: "todo" },
            { id: "s3", title: "Past performance", owner: "", status: "todo" },
            { id: "s4", title: "Price", owner: "", status: "todo" },
          ]
        : [
            { id: "s1", title: "Organization & capacity", owner: "", status: "todo" },
            { id: "s2", title: "Program design", owner: "", status: "todo" },
            { id: "s3", title: "Evaluation", owner: "", status: "todo" },
            { id: "s4", title: "Budget narrative", owner: "", status: "todo" },
          ];
    const criteria = sections.map((s, i) => ({
      id: `c${i + 1}`,
      ref: newType === "rfp" ? `M.${i + 1}` : `NOFO.${i + 1}`,
      text: s.title,
      pts: newType === "rfp" ? [25, 25, 25, 25][i] : [20, 30, 25, 25][i],
      sectionId: s.id,
    }));
    const created = mutateAddPursuit(
      {
        name,
        buyer: newBuyer.trim(),
        type: newType,
        sections,
        criteria,
        team: { writers: [], reviewers: [], approver: trial ? (mayAssign ? actor?.email : "") : "approver" },
      },
      { demo },
    );
    setNewName("");
    setNewBuyer("");
    setSelectedId(created.id);
    refresh();
  };

  const renderChecklist = (gateId, rows) => {
    const gate = pursuit?.gates.find((g) => g.k === gateId);
    if (!gate) return null;
    return (
      <ul className="mt-3 space-y-2">
        {rows.map(([key, en, ar]) => (
          <li key={key} className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              className="mt-1"
              checked={Boolean(gate.checklist?.[key])}
              disabled={locked}
              onChange={(e) => onToggleCheck(gateId, key, e.target.checked)}
            />
            <span>{pmText(en, ar, isAr)}</span>
          </li>
        ))}
      </ul>
    );
  };

  const renderScorePanel = (gateId) => {
    if (!pursuit) return null;
    const gate = pursuit.gates.find((g) => g.k === gateId);
    if (!gate) return null;
    const isRed = gateId === "red";
    return (
      <div className="mt-4 space-y-3">
        {isRed && redScore && (
          <div className={`${GRANARY_CARD_SOFT} px-4 py-3`}>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {pmText("Predicted evaluator score", "درجة المقيّم المتوقعة", isAr)}
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {redScore.earned}
              <span className="text-base font-normal text-slate-500"> / {redScore.possible}</span>
              <span className="ms-2 text-base font-medium text-slate-600 dark:text-slate-300">
                ({redScore.pct}%)
              </span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {pmText(
                "Weighted from 1–5 ratings against published points.",
                "مرجّحة من تقييمات ١–٥ مقابل النقاط المنشورة.",
                isAr,
              )}
            </p>
          </div>
        )}
        {(isRed ? pursuit.criteria : pursuit.sections).map((row) => {
          const sectionId = isRed ? row.sectionId : row.id;
          const title = isRed
            ? `${row.ref || ""} · ${row.text}`.trim()
            : row.title;
          const entry = gate.scores[sectionId] || { s: 0, str: "", weak: "" };
          const pts = isRed ? row.pts : null;
          return (
            <div key={sectionId || row.id} className={`${GRANARY_CARD} p-3`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h4>
                {pts != null && (
                  <span className="text-xs tabular-nums text-slate-500">
                    {pts} {pmText("pts", "نقطة", isAr)}
                  </span>
                )}
              </div>
              {isRed && (
                <p className="mt-0.5 text-xs text-slate-500">{sectionTitle(sectionId)}</p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <select
                  className={`${GRANARY_INPUT} max-w-[220px]`}
                  value={entry.s || ""}
                  disabled={locked}
                  onChange={(e) =>
                    onScore(gateId, sectionId, { s: e.target.value ? Number(e.target.value) : 0 })
                  }
                  aria-label={pmText("Score", "الدرجة", isAr)}
                >
                  <option value="">{pmText("Not scored", "غير مقيّم", isAr)}</option>
                  {SCORE_SCALE.map((s) => (
                    <option key={s.value} value={s.value}>
                      {scoreLabel(s.value)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <input
                  className={GRANARY_INPUT}
                  placeholder={pmText("Strength", "نقطة قوة", isAr)}
                  value={entry.str || ""}
                  disabled={locked}
                  onChange={(e) => onScore(gateId, sectionId, { str: e.target.value })}
                />
                <input
                  className={GRANARY_INPUT}
                  placeholder={pmText("Weakness / gap", "ضعف / فجوة", isAr)}
                  value={entry.weak || ""}
                  disabled={locked}
                  onChange={(e) => onScore(gateId, sectionId, { weak: e.target.value })}
                />
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6" dir={isRTLMode ? "rtl" : "ltr"}>
      <header className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {pmText("Color Team Reviews", "مراجعات فرق الألوان", isAr)}
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600 dark:text-slate-300">
          {pmText(
            "Blue → Pink → Red → Green → Gold gates with scoring and Approver sign-off before submit.",
            "بوابات أزرق ← وردي ← أحمر ← أخضر ← ذهبي مع التقييم واعتماد الموقّع قبل التقديم.",
            isAr,
          )}
        </p>
      </header>

      {banner ? (
        <div className={`${GRANARY_PANEL} mb-4 border-[#3D4F66]/30 text-sm text-slate-800 dark:text-slate-100`}>
          {banner}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <aside className="space-y-4">
          <section className={`${GRANARY_PANEL}`}>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              {pmText("Pursuits", "المساعي", isAr)}
            </h2>
            <ul className="mt-3 space-y-2">
              {pursuits.length === 0 && (
                <li className="text-sm text-slate-500">
                  {trial
                    ? pmText(
                        "Blank slate for your company. Create a pursuit to start Blue → Gold reviews.",
                        "لوحة فارغة لشركتك. أنشئ مسعى لبدء مراجعات أزرق ← ذهبي.",
                        isAr,
                      )
                    : pmText("No pursuits yet. Create one to start.", "لا مساعي بعد. أنشئ واحداً للبدء.", isAr)}
                </li>
              )}
              {pursuits.map((p) => {
                const g = currentGate(p);
                const approved = Boolean(p.approval);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(p.id)}
                      className={`w-full rounded-[10px] border px-3 py-2 text-start transition ${
                        selectedId === p.id
                          ? "border-[#3D4F66] bg-[#F0F3F7] dark:border-[#8FA3B8] dark:bg-[#0B1017]"
                          : "border-transparent hover:bg-[#F4F6F9] dark:hover:bg-[#0B1017]"
                      }`}
                    >
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">{p.name}</div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {typeLabel(p.type, isAr)} · {p.buyer || "—"}
                      </div>
                      <div className="mt-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        {approved
                          ? pmText("Approved", "معتمد", isAr)
                          : g
                            ? GATE_BY_ID[g.k]?.label || g.k
                            : "—"}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className={`${GRANARY_PANEL}`}>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              {pmText("New pursuit", "مسعى جديد", isAr)}
            </h2>
            <div className="mt-3 space-y-2">
              <input
                className={GRANARY_INPUT}
                placeholder={pmText("Name", "الاسم", isAr)}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <input
                className={GRANARY_INPUT}
                placeholder={pmText("Buyer / funder", "المشتري / الممول", isAr)}
                value={newBuyer}
                onChange={(e) => setNewBuyer(e.target.value)}
              />
              <select
                className={GRANARY_INPUT}
                value={newType}
                onChange={(e) => setNewType(e.target.value)}
              >
                <option value="grant">{typeLabel("grant", isAr)}</option>
                <option value="rfp">{typeLabel("rfp", isAr)}</option>
              </select>
              <button type="button" className={GRANARY_BTN_PRIMARY} onClick={onCreatePursuit}>
                <FiPlus /> {pmText("Create", "إنشاء", isAr)}
              </button>
            </div>
          </section>
        </aside>

        <main className="min-w-0 space-y-5">
          {!pursuit ? (
            <div className={`${GRANARY_PANEL} text-sm text-slate-500`}>
              {pmText("Select or create a pursuit.", "اختر أو أنشئ مسعى.", isAr)}
            </div>
          ) : (
            <>
              <section className={`${GRANARY_PANEL}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold text-slate-900 dark:text-white">{pursuit.name}</h2>
                    <p className="mt-1 text-sm text-slate-500">
                      {typeLabel(pursuit.type, isAr)} · {pursuit.buyer || "—"} ·{" "}
                      {pmText("Due", "الاستحقاق", isAr)} {pursuit.due}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {pmText("Approver", "المعتمد", isAr)}: {pursuit.team.approver || "—"} ·{" "}
                      {openCount} {pmText("open findings", "ملاحظات مفتوحة", isAr)}
                      {openMajors > 0
                        ? ` · ${openMajors} ${pmText("major", "رئيسية", isAr)}`
                        : ""}
                    </p>
                  </div>
                  {pursuit.approval ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                      <FiLock /> {pmText("Signed off", "تم الاعتماد", isAr)} · {pursuit.approval.by}
                    </span>
                  ) : locked ? (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                      <FiLock /> {pmText("Locked", "مقفل", isAr)}
                    </span>
                  ) : null}
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  {COLOR_GATES.map((meta) => {
                    const g = pursuit.gates.find((x) => x.k === meta.id);
                    if (!g) return null;
                    const open = g.items.filter((i) => i.status === "open").length;
                    return (
                      <div
                        key={meta.id}
                        className={`${GRANARY_CARD} p-3 ${g.status === "active" ? "ring-1 ring-[#3D4F66]/25" : ""}`}
                      >
                        <span
                          className="inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold"
                          style={{ color: meta.color, background: meta.bg }}
                        >
                          {meta.label}
                        </span>
                        <p className="mt-2 text-xs text-slate-500">{meta.purpose}</p>
                        <p className="mt-1 text-sm font-semibold text-slate-800 dark:text-slate-100">
                          {statusLabel(g.status, isAr)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {g.due} · {open} {pmText("open", "مفتوح", isAr)}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {g.status === "scheduled" && !locked && (
                            <button
                              type="button"
                              className={`${GRANARY_BTN_SECONDARY} min-h-[32px] px-2 py-1 text-xs`}
                              onClick={() => onStartGate(meta.id)}
                            >
                              {pmText("Start", "بدء", isAr)}
                            </button>
                          )}
                          {g.status === "active" && !locked && (
                            <>
                              <button
                                type="button"
                                className={`${GRANARY_BTN_PRIMARY} min-h-[32px] px-2 py-1 text-xs`}
                                onClick={() => onCompleteGate(meta.id, false)}
                              >
                                {pmText("Complete", "إكمال", isAr)}
                              </button>
                              <button
                                type="button"
                                className={`${GRANARY_BTN_SECONDARY} min-h-[32px] px-2 py-1 text-xs`}
                                onClick={() => onCompleteGate(meta.id, true)}
                              >
                                {pmText("Skip", "تخطي", isAr)}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {active && (
                <section className={`${GRANARY_PANEL}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                        {GATE_BY_ID[active.k]?.label || active.k}
                      </h3>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                        {GATE_BY_ID[active.k]?.charter}
                      </p>
                    </div>
                  </div>

                  {active.k === "blue" && renderChecklist("blue", BLUE_CHECKS)}
                  {active.k === "pink" && (
                    <>
                      {renderChecklist("pink", PINK_CHECKS)}
                      {renderScorePanel("pink")}
                    </>
                  )}
                  {active.k === "red" && renderScorePanel("red")}
                  {active.k === "green" && renderChecklist("green", GREEN_CHECKS)}
                  {active.k === "gold" && renderChecklist("gold", GOLD_CHECKS)}

                  {(active.k === "pink" || active.k === "red" || active.k === "gold") && !locked && (
                    <div className="mt-5 border-t border-[#D8E0EA] pt-4 dark:border-[#2A3548]">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {pmText("Add finding", "إضافة ملاحظة", isAr)}
                      </h4>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <input
                          className={`${GRANARY_INPUT} min-w-[220px] flex-1`}
                          value={findingText}
                          onChange={(e) => setFindingText(e.target.value)}
                          placeholder={pmText("Specific, fixable finding…", "ملاحظة محددة قابلة للإصلاح…", isAr)}
                        />
                        <select
                          className={`${GRANARY_INPUT} max-w-[180px]`}
                          value={findingSec}
                          onChange={(e) => setFindingSec(e.target.value)}
                        >
                          <option value="">{pmText("Section", "القسم", isAr)}</option>
                          {pursuit.sections.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.title}
                            </option>
                          ))}
                        </select>
                        <select
                          className={`${GRANARY_INPUT} max-w-[140px]`}
                          value={findingSev}
                          onChange={(e) => setFindingSev(e.target.value)}
                        >
                          <option value="major">{sevLabel("major", isAr)}</option>
                          <option value="minor">{sevLabel("minor", isAr)}</option>
                          <option value="info">{sevLabel("info", isAr)}</option>
                        </select>
                        <button type="button" className={GRANARY_BTN_PRIMARY} onClick={onAddFinding}>
                          <FiPlus /> {pmText("Add", "إضافة", isAr)}
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              )}

              <section className={`${GRANARY_PANEL}`}>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                  {pmText("Deficiency register", "سجل النواقص", isAr)}
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  {pmText(
                    "Findings stay open until writers close them. Majors block Red complete and Approver sign-off.",
                    "تبقى الملاحظات مفتوحة حتى يغلقها الكتّاب. الرئيسية تمنع إكمال الأحمر واعتماد الموقّع.",
                    isAr,
                  )}
                </p>
                <ul className="mt-3 space-y-2">
                  {findings.length === 0 && (
                    <li className="text-sm text-slate-500">
                      {pmText("No findings yet.", "لا ملاحظات بعد.", isAr)}
                    </li>
                  )}
                  {findings.map((it) => (
                    <li
                      key={it.id}
                      className={`${GRANARY_CARD} flex flex-wrap items-start justify-between gap-3 p-3`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                            style={{
                              color: GATE_BY_ID[it.gate]?.color,
                              background: GATE_BY_ID[it.gate]?.bg,
                            }}
                          >
                            {GATE_BY_ID[it.gate]?.label || it.gate}
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                              it.sev === "major"
                                ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200"
                                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                          >
                            {sevLabel(it.sev, isAr)}
                          </span>
                          <span className="text-xs text-slate-500">{sectionTitle(it.sec)}</span>
                        </div>
                        <p className="mt-1 text-sm text-slate-800 dark:text-slate-100">{it.text}</p>
                      </div>
                      <button
                        type="button"
                        disabled={locked}
                        className={`${GRANARY_BTN_SECONDARY} min-h-[32px] px-2 py-1 text-xs`}
                        onClick={() =>
                          onToggleFinding(it.id, it.status === "open" ? "closed" : "open")
                        }
                      >
                        {it.status === "open"
                          ? pmText("Close", "إغلاق", isAr)
                          : pmText("Reopen", "إعادة فتح", isAr)}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>

              <section className={`${GRANARY_PANEL}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                      {pmText("Approver sign-off", "اعتماد الموقّع", isAr)}
                    </h3>
                    <p className="mt-1 text-sm text-slate-500">
                      {pmText(
                        "Nothing is submission-ready until an authorized approver signs off.",
                        "لا شيء جاهز للتقديم حتى يعتمد موقّع مخوّل.",
                        isAr,
                      )}
                    </p>
                  </div>
                  {pursuit.approval ? (
                    <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">
                      <FiCheck /> {pursuit.approval.by} · {pursuit.approval.at}
                    </span>
                  ) : null}
                </div>

                {!locked && mayAssign && (
                  <div className="mt-3 max-w-sm">
                    <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {pmText("Approver", "المعتمد", isAr)}
                    </label>
                    <input
                      className={`${GRANARY_INPUT} mt-1`}
                      value={pursuit.team.approver || ""}
                      onChange={(e) => onSetApprover(e.target.value)}
                      placeholder={pmText(trial ? "Approver account email" : "Name or email", "البريد الإلكتروني للمعتمد", isAr)}
                    />
                  </div>
                )}

                <ul className="mt-4 space-y-2">
                  {signChecks.map(([key, ok, detail]) => (
                    <li key={key} className="flex items-start gap-2 text-sm">
                      <span
                        className={`mt-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                          ok
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200"
                            : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
                        }`}
                      >
                        {ok ? "✓" : "!"}
                      </span>
                      <span className="text-slate-700 dark:text-slate-200">
                        {pmText(
                          (SIGN_OFF_LABELS[key] && SIGN_OFF_LABELS[key][0]) || key,
                          (SIGN_OFF_LABELS[key] && SIGN_OFF_LABELS[key][1]) || key,
                          isAr,
                        )}
                        {detail && key !== "approverSet" ? (
                          <span className="ms-1 text-xs text-slate-400">({detail})</span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {pursuit.approval ? (
                    <>
                      <button type="button" className={GRANARY_BTN_PRIMARY} onClick={onExportPacket}>
                        <FiDownload />{" "}
                        {pmText("Download submission packet", "تنزيل حزمة التقديم", isAr)}
                      </button>
                      <button type="button" className={GRANARY_BTN_SECONDARY} disabled={!canWithdraw} onClick={onWithdraw}>
                        <FiUnlock /> {pmText("Withdraw approval", "سحب الموافقة", isAr)}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={GRANARY_BTN_PRIMARY}
                        disabled={!canSign}
                        onClick={onApprove}
                      >
                        <FiCheck />{" "}
                        {pmText(
                          `Sign off as ${pursuit.team.approver || "approver"}`,
                          `اعتماد باسم ${pursuit.team.approver || "المعتمد"}`,
                          isAr,
                        )}
                      </button>
                      {!canSign && (
                        <span className="text-xs text-slate-500">
                          {pmText(
                            !mayApprove ? "Your role cannot approve reviews." : !assigned ? "Only the assigned approver can sign." : "Complete all gates and close majors to enable sign-off.",
                            mayApprove ? "أكمل كل البوابات وأغلق الملاحظات الرئيسية لتفعيل الاعتماد." : "لا يسمح دورك باعتماد المراجعات.",
                            isAr,
                          )}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
