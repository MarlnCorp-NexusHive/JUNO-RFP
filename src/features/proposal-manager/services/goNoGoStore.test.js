/**
 * Go / No-Go — three-pillar weighted score, thresholds, hard gates.
 */
import { describe, it, expect } from "vitest";
import {
  DECISION,
  THRESHOLDS,
  computeGoNoGoScore,
  normalizeAssessment,
  pillarPercent,
  suggestQuestionsRating,
  suggestTimelineRating,
} from "./goNoGoStore.js";

describe("goNoGoStore", () => {
  describe("suggestTimelineRating", () => {
    it("scores RFP windows by remaining days", () => {
      expect(suggestTimelineRating(21, "rfp")).toBe(5);
      expect(suggestTimelineRating(14, "rfp")).toBe(4);
      expect(suggestTimelineRating(10, "rfp")).toBe(3);
      expect(suggestTimelineRating(7, "rfp")).toBe(2);
      expect(suggestTimelineRating(3, "rfp")).toBe(1);
    });

    it("uses a shorter ladder for RFI", () => {
      expect(suggestTimelineRating(14, "rfi")).toBe(5);
      expect(suggestTimelineRating(5, "rfi")).toBe(2);
      expect(suggestTimelineRating(2, "rfi")).toBe(1);
    });

    it("returns null when days are missing", () => {
      expect(suggestTimelineRating(null, "rfp")).toBeNull();
    });
  });

  describe("suggestQuestionsRating", () => {
    it("maps coverage percent to 1–5", () => {
      expect(suggestQuestionsRating(45, 50)).toBe(5);
      expect(suggestQuestionsRating(38, 50)).toBe(4);
      expect(suggestQuestionsRating(28, 50)).toBe(3);
      expect(suggestQuestionsRating(18, 50)).toBe(2);
      expect(suggestQuestionsRating(5, 50)).toBe(1);
    });

    it("returns null for invalid totals", () => {
      expect(suggestQuestionsRating(3, 0)).toBeNull();
      expect(suggestQuestionsRating(null, 10)).toBeNull();
    });
  });

  describe("pillarPercent", () => {
    it("maps rating 1–5 to 20–100", () => {
      expect(pillarPercent(1)).toBe(20);
      expect(pillarPercent(3)).toBe(60);
      expect(pillarPercent(5)).toBe(100);
    });
  });

  describe("computeGoNoGoScore", () => {
    it("weights the three pillars to a percent", () => {
      // All 5 → 100
      const full = computeGoNoGoScore({
        timeline: { rating: 5 },
        resources: { rating: 5 },
        questions: { rating: 5 },
      });
      expect(full.pct).toBe(100);
      expect(full.decision).toBe(DECISION.GO);

      // All 3 → 60 → Conditional
      const mid = computeGoNoGoScore({
        timeline: { rating: 3 },
        resources: { rating: 3 },
        questions: { rating: 3 },
      });
      expect(mid.pct).toBe(60);
      expect(mid.decision).toBe(DECISION.CONDITIONAL);
      expect(mid.pct).toBeGreaterThanOrEqual(THRESHOLDS.conditional);
      expect(mid.pct).toBeLessThan(THRESHOLDS.go);
    });

    it("forces No-Go when timeline or resources is a critical gap", () => {
      const out = computeGoNoGoScore({
        timeline: { rating: 1 },
        resources: { rating: 5 },
        questions: { rating: 5 },
      });
      expect(out.gated).toBe(true);
      expect(out.decision).toBe(DECISION.NO_GO);
      expect(out.hardGateReason).toMatch(/timeline/i);
    });

    it("honors an explicit decision override", () => {
      const out = computeGoNoGoScore({
        timeline: { rating: 1 },
        resources: { rating: 1 },
        questions: { rating: 1 },
        decisionOverride: "go",
      });
      expect(out.decision).toBe(DECISION.GO);
    });
  });

  describe("normalizeAssessment", () => {
    it("derives timeline rating from deadline when missing", () => {
      const asOf = "2026-01-01";
      const row = normalizeAssessment({
        name: "Test RFP",
        solicitationType: "rfp",
        asOf,
        deadline: "2026-01-22", // 21 days
        timeline: { rating: 0 },
        resources: { rating: 4 },
        questions: { rating: 4 },
      });
      expect(row.timeline.daysAvailable).toBe(21);
      expect(row.timeline.rating).toBe(5);
      expect(row.scorePct).toBeGreaterThanOrEqual(THRESHOLDS.go);
      expect(row.decision).toBe(DECISION.GO);
    });

    it("derives questions rating from coverage counts", () => {
      const row = normalizeAssessment({
        name: "Coverage test",
        timeline: { rating: 4 },
        resources: { rating: 4 },
        questions: { totalQuestions: 40, answerableQuestions: 36 },
      });
      expect(row.questions.rating).toBe(5);
    });
  });
});
