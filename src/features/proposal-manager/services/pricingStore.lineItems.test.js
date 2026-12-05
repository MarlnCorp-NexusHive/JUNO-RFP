/**
 * Supplier pricing line math: Total cost and Final Pricing.
 */
import { describe, it, expect } from "vitest";
import {
  computeLineTotals,
  getLineItemsSummary,
} from "./pricingStore.js";

describe("supplier pricing line items", () => {
  it("computes total cost as qty × unit rate", () => {
    const row = computeLineTotals({ unitQty: 120, unitRate: 185, marginPct: 0 });
    expect(row.totalCost).toBe(22200);
    expect(row.finalPrice).toBe(22200);
  });

  it("applies margin % as markup on cost for final pricing", () => {
    // 100 hrs × $100 = $10,000 cost; 15% markup → $11,500
    const row = computeLineTotals({ unitQty: 100, unitRate: 100, marginPct: 15 });
    expect(row.totalCost).toBe(10000);
    expect(row.marginPct).toBe(15);
    expect(row.finalPrice).toBe(11500);
  });

  it("summarizes blended margin across rows", () => {
    const a = { ...computeLineTotals({ unitQty: 10, unitRate: 100, marginPct: 10 }), id: "a" };
    const b = { ...computeLineTotals({ unitQty: 10, unitRate: 100, marginPct: 20 }), id: "b" };
    // costs 1000+1000=2000; finals 1100+1200=2300; blended = 15%
    const summary = getLineItemsSummary({ lineItems: [a, b] });
    expect(summary.rowCount).toBe(2);
    expect(summary.totalCost).toBe(2000);
    expect(summary.finalPricing).toBe(2300);
    expect(summary.blendedMargin).toBe(15);
  });
});
