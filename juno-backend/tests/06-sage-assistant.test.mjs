import test from "node:test";
import assert from "node:assert/strict";
import { isProtectedProductPath } from "../planPolicy.js";
import {
  buildAssistMessages,
  buildWorkspaceBrief,
  guideAnswer,
  spokenName,
} from "../sageAssistant.js";

test("Sage Assistant speaks to the person by first name", () => {
  assert.equal(spokenName({ name: "Jordan Mitchell" }), "Jordan");
  assert.equal(spokenName({ name: "Proposal Manager", email: "jordan@juno" }), "Jordan");
  assert.equal(spokenName({ email: "ana.lopez@brightfutures.org" }), "Ana");
});

test("workspace brief keeps pursuit facts and hides pricing without permission", () => {
  const brief = buildWorkspaceBrief({
    grantPipeline: { items: [{ name: "Workforce grant", funder: "EDA", stage: "drafting", due: "2026-12-20", req: 250000 }] },
    pricing: { laborRates: [{ role: "Analyst" }], lineItems: [{ id: 1 }] },
  }, { canSeePricing: false });
  assert.equal(brief.pipeline[0].name, "Workforce grant");
  assert.equal(brief.pipeline[0].requested, undefined);
  assert.equal(brief.pricing, null);
});

test("guide answers use the person's name and a product page", () => {
  const answer = guideAnswer({
    question: "Where do color-team reviews happen?",
    name: "Jordan",
    route: "/app/home",
    workspace: { pipeline: [], tasks: [] },
  });
  assert.match(answer, /^Jordan,/);
  assert.match(answer, /\/app\/color-reviews/);
});

test("assistant prompt requires the person's name and stays on the protected Sage route", () => {
  const messages = buildAssistMessages({
    name: "Aiyana",
    role: "writer",
    plan: "professional",
    features: ["sageAi", "collaboration"],
    route: "/app/workspace",
    workspace: { pipeline: [] },
    history: [],
    question: "How do I assign a question?",
  });
  assert.match(messages[0].content, /Address them as Aiyana/);
  assert.equal(messages.at(-1).content, "How do I assign a question?");
  assert.equal(isProtectedProductPath("/sage/assist"), true);
});
