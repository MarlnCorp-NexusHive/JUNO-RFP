/**
 * Color Team Reviews — weighted scoring, gate exit rules, approver sign-off.
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  buildSubmissionPacket,
  canApprovePursuit,
  canCompleteRedGate,
  computeWeightedRedScore,
  countOpenMajors,
  getDemoColorReviews,
  getSignOffChecks,
  normalizePursuit,
} from "./colorReviewsStore.js";

function withRedScores(pursuit, scoresBySection) {
  return normalizePursuit({
    ...pursuit,
    gates: pursuit.gates.map((g) =>
      g.k === "red"
        ? {
            ...g,
            status: "active",
            scores: Object.fromEntries(
              Object.entries(scoresBySection).map(([id, s]) => [
                id,
                typeof s === "object" ? s : { s, str: "", weak: "" },
              ]),
            ),
          }
        : g,
    ),
  });
}

function closeAllMajors(pursuit) {
  return normalizePursuit({
    ...pursuit,
    gates: pursuit.gates.map((g) => ({
      ...g,
      items: g.items.map((it) =>
        it.sev === "major" ? { ...it, status: "closed" } : it,
      ),
    })),
  });
}

function setGateStatus(pursuit, gateId, status) {
  return normalizePursuit({
    ...pursuit,
    gates: pursuit.gates.map((g) => (g.k === gateId ? { ...g, status } : g)),
  });
}

describe("colorReviewsStore", () => {
  let grant;
  let rfp;

  beforeEach(() => {
    const demos = getDemoColorReviews();
    grant = demos.find((p) => p.type === "grant");
    rfp = demos.find((p) => p.type === "rfp");
  });

  describe("computeWeightedRedScore", () => {
    it("returns zero earned when Red has no ratings", () => {
      const out = computeWeightedRedScore(rfp);
      expect(out.possible).toBe(100);
      expect(out.earned).toBe(0);
      expect(out.pct).toBe(0);
      expect(out.rows).toHaveLength(4);
    });

    it("weights 1–5 ratings against criterion points", () => {
      // All Outstanding (5/5) → 100% of points
      const full = withRedScores(rfp, { s1: 5, s2: 5, s3: 5, s4: 5 });
      const outFull = computeWeightedRedScore(full);
      expect(outFull.earned).toBe(100);
      expect(outFull.pct).toBe(100);

      // Acceptable (3/5) on all → 60%
      const mid = withRedScores(rfp, { s1: 3, s2: 3, s3: 3, s4: 3 });
      const outMid = computeWeightedRedScore(mid);
      expect(outMid.earned).toBe(60);
      expect(outMid.pct).toBe(60);

      // Mixed: 5 on 25, 4 on 25, 3 on 20, 2 on 30
      // 25 + 20 + 12 + 12 = 69
      const mixed = withRedScores(rfp, { s1: 5, s2: 4, s3: 3, s4: 2 });
      const outMixed = computeWeightedRedScore(mixed);
      expect(outMixed.earned).toBe(69);
      expect(outMixed.pct).toBe(69);
    });

    it("works for grant NOFO point totals", () => {
      const scored = withRedScores(grant, {
        s1: 5,
        s2: 4,
        s3: 3,
        s4: 5,
        s5: 2,
        s6: 4,
        s7: 5,
      });
      // 10 + 16 + 12 + 15 + 4 + 12 + 10 = 79
      const out = computeWeightedRedScore(scored);
      expect(out.possible).toBe(100);
      expect(out.earned).toBe(79);
    });
  });

  describe("gate exit rules", () => {
    it("blocks Red complete while open majors exist", () => {
      expect(countOpenMajors(grant)).toBeGreaterThan(0);
      expect(canCompleteRedGate(grant)).toBe(false);
      const cleaned = closeAllMajors(grant);
      expect(countOpenMajors(cleaned)).toBe(0);
      expect(canCompleteRedGate(cleaned)).toBe(true);
    });

    it("requires all gates done/skipped, no majors, and approver for sign-off", () => {
      expect(canApprovePursuit(grant)).toBe(false);

      let p = closeAllMajors(grant);
      p = setGateStatus(p, "blue", "done");
      p = setGateStatus(p, "pink", "done");
      p = setGateStatus(p, "red", "done");
      p = setGateStatus(p, "green", "done");
      p = setGateStatus(p, "gold", "done");
      expect(canApprovePursuit(p)).toBe(true);

      const checks = getSignOffChecks(p);
      const byKey = Object.fromEntries(checks.map(([k, ok]) => [k, ok]));
      expect(byKey.allGatesComplete).toBe(true);
      expect(byKey.noOpenMajors).toBe(true);
      expect(byKey.approverSet).toBe(true);
      expect(byKey.matrixMapped).toBe(true);
      expect(byKey.priceGate).toBe(true);
    });

    it("fails sign-off when approver is missing", () => {
      let p = closeAllMajors(rfp);
      p = setGateStatus(p, "blue", "done");
      p = setGateStatus(p, "pink", "done");
      p = setGateStatus(p, "red", "done");
      p = setGateStatus(p, "green", "skipped");
      p = setGateStatus(p, "gold", "done");
      p = normalizePursuit({ ...p, team: { ...p.team, approver: "" } });
      expect(canApprovePursuit(p)).toBe(false);
      const checks = getSignOffChecks(p);
      expect(checks.find(([k]) => k === "approverSet")[1]).toBe(false);
    });
  });

  describe("buildSubmissionPacket", () => {
    it("marks packet submission-ready only after approval", () => {
      const locked = normalizePursuit({
        ...rfp,
        approval: { by: "rosa", at: "2026-12-04", note: "" },
        locked: true,
      });
      const packet = buildSubmissionPacket(locked);
      expect(packet.kind).toBe("juno-color-review-submission");
      expect(packet.submissionReady).toBe(true);
      expect(packet.approval.by).toBe("rosa");
      expect(packet.redScore.possible).toBe(100);

      const open = buildSubmissionPacket(rfp);
      expect(open.submissionReady).toBe(false);
    });
  });
});
