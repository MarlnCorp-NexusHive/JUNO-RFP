import React, { useMemo, useState } from "react";
import { FiPlus, FiTrash2 } from "react-icons/fi";
import {
  computeLineTotals,
  formatMoney,
  getLineItemsSummary,
} from "../services/pricingStore.js";
import {
  GRANARY_BTN_PRIMARY,
  GRANARY_BTN_SECONDARY,
  GRANARY_CARD,
  GRANARY_INPUT,
  GRANARY_PANEL,
} from "../../../styles/granarySurfaces.js";

const emptyDraft = () => ({
  supplierName: "",
  unitName: "",
  unitQty: 1,
  unitRate: 0,
  marginPct: 15,
  unitLabel: "/hr",
});

function moneyInput(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Tabular supplier pricing list:
 * Supplier · Unit · Unit/qty (/hr) · Total cost · Margin % · Final Pricing
 */
export default function SupplierPricingTable({
  items = [],
  currency = "USD",
  editable = true,
  isArabic = false,
  onAdd,
  onUpdate,
  onRemove,
}) {
  const t = (en, ar) => (isArabic ? ar : en);
  const [draft, setDraft] = useState(emptyDraft);
  const [showForm, setShowForm] = useState(false);

  const summary = useMemo(() => getLineItemsSummary({ lineItems: items }), [items]);
  const draftComputed = useMemo(
    () =>
      computeLineTotals({
        unitQty: draft.unitQty,
        unitRate: draft.unitRate,
        marginPct: draft.marginPct,
      }),
    [draft.unitQty, draft.unitRate, draft.marginPct],
  );

  const submitDraft = (e) => {
    e.preventDefault();
    if (!editable || typeof onAdd !== "function") return;
    if (!String(draft.supplierName || "").trim() && !String(draft.unitName || "").trim()) return;
    onAdd({
      supplierName: String(draft.supplierName || "").trim(),
      unitName: String(draft.unitName || "").trim(),
      unitQty: moneyInput(draft.unitQty),
      unitRate: moneyInput(draft.unitRate),
      marginPct: moneyInput(draft.marginPct),
      unitLabel: String(draft.unitLabel || "/hr").trim() || "/hr",
    });
    setDraft(emptyDraft());
    setShowForm(false);
  };

  return (
    <section className={`${GRANARY_PANEL} space-y-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
            {t("Supplier pricing list", "قائمة تسعير الموردين")}
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            {t(
              "Unit cost × quantity = total cost. Final pricing applies your margin % as markup on cost.",
              "تكلفة الوحدة × الكمية = التكلفة الإجمالية. السعر النهائي يطبق هامش الربح كنسبة على التكلفة.",
            )}
          </p>
        </div>
        {editable && (
          <button
            type="button"
            className={GRANARY_BTN_PRIMARY}
            onClick={() => setShowForm((v) => !v)}
          >
            <FiPlus /> {showForm ? t("Close", "إغلاق") : t("Add line", "إضافة سطر")}
          </button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className={`${GRANARY_CARD} px-3 py-2`}>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">{t("Rows", "صفوف")}</p>
          <p className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {summary.rowCount}
          </p>
        </div>
        <div className={`${GRANARY_CARD} px-3 py-2`}>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">
            {t("Total cost", "التكلفة الإجمالية")}
          </p>
          <p className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatMoney(summary.totalCost, currency)}
          </p>
        </div>
        <div className={`${GRANARY_CARD} px-3 py-2`}>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">
            {t("Blended margin", "الهامش المدمج")}
          </p>
          <p className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {summary.blendedMargin}%
          </p>
        </div>
        <div className={`${GRANARY_CARD} px-3 py-2`}>
          <p className="text-[11px] uppercase tracking-wide text-slate-500">
            {t("Final pricing", "التسعير النهائي")}
          </p>
          <p className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatMoney(summary.finalPricing, currency)}
          </p>
        </div>
      </div>

      {showForm && editable && (
        <form onSubmit={submitDraft} className={`${GRANARY_CARD} grid gap-3 p-4 md:grid-cols-3`}>
          <label className="text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">
              {t("Supplier name", "اسم المورد")}
            </span>
            <input
              className={GRANARY_INPUT}
              value={draft.supplierName}
              onChange={(e) => setDraft((d) => ({ ...d, supplierName: e.target.value }))}
              placeholder={t("e.g. Apex Staffing", "مثال: Apex Staffing")}
              required
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">
              {t("Unit name", "اسم الوحدة")}
            </span>
            <input
              className={GRANARY_INPUT}
              value={draft.unitName}
              onChange={(e) => setDraft((d) => ({ ...d, unitName: e.target.value }))}
              placeholder={t("e.g. Senior Analyst", "مثال: محلل أول")}
              required
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">
              {t("Unit label", "تسمية الوحدة")}
            </span>
            <select
              className={GRANARY_INPUT}
              value={draft.unitLabel}
              onChange={(e) => setDraft((d) => ({ ...d, unitLabel: e.target.value }))}
            >
              <option value="/hr">/hr</option>
              <option value="/day">/day</option>
              <option value="/ea">/ea</option>
              <option value="/mo">/mo</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">
              {t("Quantity", "الكمية")}
            </span>
            <input
              type="number"
              min="0"
              step="0.1"
              className={GRANARY_INPUT}
              value={draft.unitQty}
              onChange={(e) => setDraft((d) => ({ ...d, unitQty: e.target.value }))}
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">
              {t("Unit rate", "سعر الوحدة")}
            </span>
            <input
              type="number"
              min="0"
              step="0.01"
              className={GRANARY_INPUT}
              value={draft.unitRate}
              onChange={(e) => setDraft((d) => ({ ...d, unitRate: e.target.value }))}
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">
              {t("Margin %", "هامش %")}
            </span>
            <input
              type="number"
              min="0"
              max="99.99"
              step="0.1"
              className={GRANARY_INPUT}
              value={draft.marginPct}
              onChange={(e) => setDraft((d) => ({ ...d, marginPct: e.target.value }))}
            />
          </label>
          <div className={`${GRANARY_CARD} px-3 py-2 md:col-span-1`}>
            <p className="text-[11px] uppercase text-slate-500">{t("Total cost", "التكلفة الإجمالية")}</p>
            <p className="font-semibold tabular-nums">{formatMoney(draftComputed.totalCost, currency)}</p>
          </div>
          <div className={`${GRANARY_CARD} px-3 py-2 md:col-span-1`}>
            <p className="text-[11px] uppercase text-slate-500">{t("Final pricing", "التسعير النهائي")}</p>
            <p className="font-semibold tabular-nums">{formatMoney(draftComputed.finalPrice, currency)}</p>
          </div>
          <div className="flex items-end md:col-span-1">
            <button type="submit" className={`${GRANARY_BTN_PRIMARY} w-full`}>
              {t("Save line", "حفظ السطر")}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-[10px] border border-[#D8E0EA] dark:border-[#2A3548]">
        <table className="min-w-full border-collapse text-sm">
          <thead className="bg-[#F4F6F9] text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-[#0B1017] dark:text-slate-400">
            <tr>
              <th className="px-3 py-2 font-semibold">{t("Supplier name", "اسم المورد")}</th>
              <th className="px-3 py-2 font-semibold">{t("Unit name", "اسم الوحدة")}</th>
              <th className="px-3 py-2 font-semibold">{t("Unit / quantity", "الوحدة / الكمية")}</th>
              <th className="px-3 py-2 font-semibold">{t("Total cost", "التكلفة الإجمالية")}</th>
              <th className="px-3 py-2 font-semibold">{t("Margin %", "هامش %")}</th>
              <th className="px-3 py-2 font-semibold">{t("Final pricing", "التسعير النهائي")}</th>
              {editable ? <th className="px-3 py-2 font-semibold" /> : null}
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td
                  colSpan={editable ? 7 : 6}
                  className="px-3 py-8 text-center text-slate-500"
                >
                  {t(
                    "No supplier lines yet. Add labor, subcontract, or material units to build the price.",
                    "لا توجد سطور موردين بعد. أضف وحدات العمالة أو المقاولين أو المواد لبناء السعر.",
                  )}
                </td>
              </tr>
            ) : (
              items.map((row) => (
                <tr
                  key={row.id}
                  className="border-t border-[#E6ECF3] text-slate-800 dark:border-[#2A3548] dark:text-slate-100"
                >
                  <td className="px-3 py-2 align-top">
                    {editable ? (
                      <input
                        className={GRANARY_INPUT}
                        value={row.supplierName}
                        onChange={(e) => onUpdate?.(row.id, { supplierName: e.target.value })}
                      />
                    ) : (
                      <span className="font-medium">{row.supplierName}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top">
                    {editable ? (
                      <input
                        className={GRANARY_INPUT}
                        value={row.unitName}
                        onChange={(e) => onUpdate?.(row.id, { unitName: e.target.value })}
                      />
                    ) : (
                      row.unitName
                    )}
                  </td>
                  <td className="px-3 py-2 align-top">
                    {editable ? (
                      <div className="flex min-w-[180px] flex-wrap gap-1">
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          className={`${GRANARY_INPUT} max-w-[90px]`}
                          value={row.unitQty}
                          onChange={(e) => onUpdate?.(row.id, { unitQty: e.target.value })}
                          aria-label={t("Quantity", "الكمية")}
                        />
                        <span className="self-center text-xs text-slate-500">×</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          className={`${GRANARY_INPUT} max-w-[100px]`}
                          value={row.unitRate}
                          onChange={(e) => onUpdate?.(row.id, { unitRate: e.target.value })}
                          aria-label={t("Unit rate", "سعر الوحدة")}
                        />
                        <span className="self-center text-xs text-slate-500">{row.unitLabel || "/hr"}</span>
                      </div>
                    ) : (
                      <span className="tabular-nums">
                        {row.unitQty} × {formatMoney(row.unitRate, currency)}
                        {row.unitLabel || "/hr"}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top font-medium tabular-nums">
                    {formatMoney(row.totalCost, currency)}
                  </td>
                  <td className="px-3 py-2 align-top">
                    {editable ? (
                      <input
                        type="number"
                        min="0"
                        max="99.99"
                        step="0.1"
                        className={`${GRANARY_INPUT} max-w-[90px]`}
                        value={row.marginPct}
                        onChange={(e) => onUpdate?.(row.id, { marginPct: e.target.value })}
                      />
                    ) : (
                      <span className="tabular-nums">{row.marginPct}%</span>
                    )}
                  </td>
                  <td className="px-3 py-2 align-top font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatMoney(row.finalPrice, currency)}
                  </td>
                  {editable ? (
                    <td className="px-3 py-2 align-top">
                      <button
                        type="button"
                        className={`${GRANARY_BTN_SECONDARY} min-h-[36px] px-2`}
                        onClick={() => onRemove?.(row.id)}
                        aria-label={t("Remove", "إزالة")}
                      >
                        <FiTrash2 />
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))
            )}
          </tbody>
          {items.length > 0 ? (
            <tfoot>
              <tr className="border-t border-[#B8C5D6] bg-[#F8FAFC] font-semibold dark:border-[#3D4F66] dark:bg-[#151D2A]">
                <td className="px-3 py-2" colSpan={3}>
                  {t("Totals", "الإجماليات")}
                </td>
                <td className="px-3 py-2 tabular-nums">{formatMoney(summary.totalCost, currency)}</td>
                <td className="px-3 py-2 tabular-nums">{summary.blendedMargin}%</td>
                <td className="px-3 py-2 tabular-nums">{formatMoney(summary.finalPricing, currency)}</td>
                {editable ? <td /> : null}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </section>
  );
}

export const DEMO_SUPPLIER_LINES = [
  {
    id: "demo-li-1",
    supplierName: "Apex Staffing LLC",
    unitName: "Proposal Manager",
    unitQty: 120,
    unitRate: 185,
    unitLabel: "/hr",
    marginPct: 18,
    ...computeLineTotals({ unitQty: 120, unitRate: 185, marginPct: 18 }),
  },
  {
    id: "demo-li-2",
    supplierName: "Northwind Graphics",
    unitName: "Desktop publishing",
    unitQty: 40,
    unitRate: 95,
    unitLabel: "/hr",
    marginPct: 22,
    ...computeLineTotals({ unitQty: 40, unitRate: 95, marginPct: 22 }),
  },
  {
    id: "demo-li-3",
    supplierName: "Riverbend Subcontractors",
    unitName: "Field technician",
    unitQty: 200,
    unitRate: 78,
    unitLabel: "/hr",
    marginPct: 12,
    ...computeLineTotals({ unitQty: 200, unitRate: 78, marginPct: 12 }),
  },
  {
    id: "demo-li-4",
    supplierName: "ClearPath Materials",
    unitName: "Safety kit",
    unitQty: 25,
    unitRate: 140,
    unitLabel: "/ea",
    marginPct: 15,
    ...computeLineTotals({ unitQty: 25, unitRate: 140, marginPct: 15 }),
  },
];
