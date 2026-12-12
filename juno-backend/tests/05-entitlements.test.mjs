import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { validSubscription, resolveEntitlements } from "../planPolicy.js";
import { saveCustomSubscription, saveStripeSubscription } from "../subscriptionLedger.js";
import { attachTrialContext, meterTrialAi } from "../trial/authMiddleware.js";
import auth from "../trial/trialRoutes.js";
import features from "../trial/featureRoutes.js";
import { protectProductRoutes, scopedWorkspaceKey } from "../trial/routeEntitlements.js";
import { isMeteredRequest } from "../trial/index.js";
import { createTrialTenant, findUserByEmail, findTenantById, loadTrialDb, saveTrialDb, purgeExpiredTenants } from "../trial/tenantStore.js";
import collaboration from "../collaboration/collaborationRoutes.js";
import { store, issueCollabToken } from "../collaboration/store.js";
import { ensureTrialAuditor } from "../collaboration/collaborationService.js";
import { applyReviewDecision, guardReviewReplace } from "../trial/reviewAuthorization.js";
import { buildWorkDocumentFromContent } from "../workDocumentBuilder.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "juno-entitlements-"));
process.env.TRIAL_DATA_PATH = path.join(tmp, "trial.json");
process.env.JUNO_SUBSCRIPTION_LEDGER_PATH = path.join(tmp, "billing.json");
// Clean up after persistence exit hooks have run.
process.once("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
const password = "Test-Password-01!";
const account = (companyName, email) => createTrialTenant({ companyName, email, password, contactName: email });
const sub = (id, plan, ref) => saveStripeSubscription(ref, id, { plan, status: "active", source: "stripe",
  expiresAt: "2099-01-01T00:00:00Z", features: [], limits: {} });

test("plain Word exports don't consume contracted AI volume; styled exports and aliases do", () => {
  const check = (method, path, body = {}, query = {}) => isMeteredRequest({ method, path, body, query });
  assert.equal(check("POST", "/generate-work-document"), false);
  assert.equal(check("POST", "/generate-rfp-document", { selectedTemplate: "classic" }), false);
  assert.equal(check("GET", "/export-document/1"), false);
  assert.equal(check("GET", "/EXPORT-DOCUMENT/1", {}, { style: "styled" }), true);
  assert.equal(check("POST", "/workspace/email-document", { kind: "Styled" }), true);
  assert.equal(check("POST", "/PRICING/AI/RISK-NOTE/"), true);
});

test("policy rejects malformed grants, enforces role ceilings and isolates custom grants", () => {
  const u = { id: "u", tenantId: "t", role: "Reviewer" }, t = { id: "t" };
  const custom = f => ({ plan: "custom", status: "active", features: f, limits: {} });
  for (const bad of [custom(["invented"]), custom(["__proto__"]), custom("erpIntegration"),
    { ...custom([]), plan: ["custom"] }, { ...custom([]), limits: { maxWorkspaces: -1 } },
    { ...custom([]), plan: "team", features: ["pricing"] }, { ...custom([]), status: "pending" }]) {
    assert.equal(validSubscription(bad), false);
    assert.deepEqual(resolveEntitlements(bad, u, t).features, []);
  }
  const a = resolveEntitlements(custom(["erpIntegration"]), u, t);
  const b = resolveEntitlements(custom(["crmIntegration"]), { ...u, tenantId: "other" }, { id: "other" });
  assert.ok(a.features.includes("colorReviews") && a.features.includes("erpIntegration"));
  assert.ok(!a.features.includes("approveReviews") && !a.features.includes("pricing") && !a.features.includes("crmIntegration"));
  assert.ok(b.features.includes("crmIntegration") && !b.features.includes("erpIntegration"));
  assert.deepEqual(resolveEntitlements(custom([]), u, { id: "other" }).features, []);
  assert.deepEqual(resolveEntitlements({ ...custom([]), tenantId: "other" }, u, t).features, []);
  assert.equal(resolveEntitlements(null, u, t).plan, "trial");
  assert.equal(resolveEntitlements(null, u, { ...t, permanent: true }).plan, "walkthrough");
});

test("reviewers with lookalike email slugs stay distinct, and an Approver cannot reassign someone else's review", () => {
  const first = ensureTrialAuditor({ tenantId: "t_collide", email: "r.x@example.test" });
  const second = ensureTrialAuditor({ tenantId: "t_collide", email: "r_x@example.test" });
  assert.notEqual(first.id, second.id);
  const actor = { id: "u", tenantId: "t", email: "r_x@example.test", role: "Approver" };
  const e = resolveEntitlements({ plan: "professional", status: "active" }, actor, { id: "t" });
  const p = { id: "r", team: { approver: first.email }, gates: [{ k: "red", status: "done", items: [] }], criteria: [], sections: [] };
  const reassigned = { ...p, team: { approver: actor.email } };
  assert.throws(() => guardReviewReplace({ pursuits: [p] }, { pursuits: [reassigned] }, e), { code: "cannot_assign_approver" });
  assert.throws(() => applyReviewDecision({ pursuits: [p] }, "r", "signoff", actor, "", e), { code: "assigned_approver_required" });
  assert.equal(applyReviewDecision({ pursuits: [reassigned] }, "r", "signoff", actor, "", e).pursuits[0].approval.by, actor.email);
});

test("HTTP: changes take effect on existing sessions; signed data survives downgrade and cannot be forged", async t => {
  const app = express(); app.use(express.json(), attachTrialContext);
  app.use("/trial/auth", auth); app.use("/trial/features", features); protectProductRoutes(app);
  app.use("/rfp-collab", collaboration);
  app.post("/pricing/ai/test", meterTrialAi, (_req, res) => res.json({ ok: true }));
  app.get("/workspace-document/:workspaceId", (req, res) => res.json({ key: scopedWorkspaceKey(req, req.params.workspaceId) }));
  app.post("/generate-work-document", async (_req, res, next) => {
    try {
      const doc = await buildWorkDocumentFromContent({ content: "Evidence of a working export. ".repeat(5), question: "Test" });
      res.send(doc.buffer);
    } catch (e) { next(e); }
  });
  const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const request = (method, url, token, body) => fetch(`http://127.0.0.1:${server.address().port}${url}`, {
    method, signal: AbortSignal.timeout(6000),
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const a = account("Alpha Billing Test", "owner@alpha.test");
  account("Alpha Billing Test", "reviewer@alpha.test");
  const b = account("Beta Billing Test", "owner@beta.test");
  const reviewer = findUserByEmail("reviewer@alpha.test");
  reviewer.role = "Reviewer"; saveTrialDb(loadTrialDb());
  sub(a.tenant.id, "team", "sub_alpha");
  const login = async email => (await request("POST", "/trial/auth/login", null, { email, password, plan: "enterprise_pro" })).json();
  const owner = await login(a.user.email), rev = await login(reviewer.email), other = await login(b.user.email);
  assert.equal(owner.entitlements.plan, "team"); assert.deepEqual(owner.user.entitlements, owner.entitlements);
  assert.equal(other.entitlements.plan, "trial");
  const p = "/trial/features/colorReviews", decision = `${p}/r1/signoff`;
  assert.equal((await request("GET", p, owner.token)).status, 403);
  assert.equal((await request("POST", "/generate-answer", null)).status, 401);
  assert.equal((await request("POST", "/grants/search", "invalid")).status, 401);
  assert.equal((await request("POST", "/generate-slide-deck", null)).status, 401);
  assert.equal((await request("POST", "/generate-slide-deck", owner.token)).status, 403);
  const doc = await request("POST", "/generate-work-document", owner.token);
  assert.equal(doc.status, 200); assert.equal(Buffer.from(await doc.arrayBuffer()).subarray(0, 2).toString(), "PK");
  const alphaWorkspace = await (await request("GET", "/workspace-document/common", owner.token)).json();
  const betaWorkspace = await (await request("GET", "/workspace-document/common", other.token)).json();
  assert.notEqual(alphaWorkspace.key, betaWorkspace.key);
  store.usersById.set("fixture_demo_pm", { id: "fixture_demo_pm", email: "demo@fixture", role: "proposal_manager" });
  const demoWorkspace = await (await request("GET", "/workspace-document/common", issueCollabToken("fixture_demo_pm"))).json();
  assert.equal(demoWorkspace.key, "scope:demo:common");
  const c = await (await request("POST", "/rfp-collab/auth/trial-session", owner.token)).json();
  assert.ok(c.token);
  assert.equal((await request("POST", "/rfp-collab/auth/trial-session", rev.token)).status, 403);
  assert.equal((await request("POST", "/rfp-collab/create-workspace", c.token, { title: "First" })).status, 201);
  assert.equal((await request("POST", "/rfp-collab/create-workspace", c.token, { title: "Second" })).status, 403);

  sub(a.tenant.id, "professional", "sub_alpha");
  const me = await (await request("GET", "/trial/auth/me", rev.token)).json();
  assert.ok(me.entitlements.features.includes("colorReviews")); assert.ok(!me.entitlements.features.includes("approveReviews"));
  const review = { id: "r1", team: { approver: a.user.email }, criteria: [], sections: [],
    gates: [{ k: "red", status: "active", items: [] }], approval: null, locked: false };
  const put = data => request("PUT", p, owner.token, { data: { pursuits: [data] } });
  assert.equal((await put(review)).status, 200);
  assert.equal((await request("POST", decision, rev.token, { by: a.user.email })).status, 403);
  assert.equal((await request("POST", decision, other.token)).status, 404);
  assert.equal((await request("POST", decision, owner.token)).status, 409);
  assert.equal((await put({ ...review, approval: { by: a.user.email } })).status, 403);
  review.gates[0].status = "done"; await put(review);
  const signed = await (await request("POST", decision, owner.token, { by: "forged", at: "1900", note: "approved" })).json();
  assert.equal(signed.data.pursuits[0].approval.by, a.user.email);
  assert.equal(signed.data.pursuits[0].approval.userId, a.user.id);
  assert.equal((await request("DELETE", p, owner.token)).status, 403);
  assert.equal((await put(review)).status, 403);
  sub(a.tenant.id, "team", "sub_alpha");
  assert.equal((await request("GET", p, owner.token)).status, 403);
  assert.equal((await request("DELETE", p, owner.token)).status, 403);
  const dsar = await (await request("GET", "/trial/auth/export-my-data", owner.token)).json();
  assert.equal(dsar.features.colorReviews, undefined);
  sub(a.tenant.id, "enterprise_pro", "sub_alpha");
  assert.deepEqual((await (await request("GET", p, owner.token)).json()).data, signed.data);
  assert.equal((await request("POST", `${p}/r1/withdraw`, owner.token)).status, 200);
  const second = await request("POST", "/rfp-collab/create-workspace", c.token, { title: "Second" });
  assert.equal(second.status, 201);
  const secondId = (await second.json()).workspace.id;
  sub(a.tenant.id, "team", "sub_alpha");
  assert.equal((await request("GET", `/rfp-collab/workspace/${secondId}`, c.token)).status, 403);
  assert.equal((await request("GET", `/workspace-document/collab_${secondId}`, owner.token)).status, 403);
  assert.equal((await (await request("GET", "/rfp-collab/workspaces", c.token)).json()).workspaces.length, 1);
  sub(a.tenant.id, "enterprise_pro", "sub_alpha");
  assert.equal((await request("GET", `/rfp-collab/workspace/${secondId}`, c.token)).status, 200);
  saveCustomSubscription(a.tenant.id, { status: "active", features: ["erpIntegration"], limits: { aiMonthlyLimit: 0 } });
  assert.equal((await request("POST", "/pricing/ai/test", owner.token)).status, 429);
  const tenant = findTenantById(a.tenant.id); tenant.trialEndsAt = "2020-01-01"; saveTrialDb(loadTrialDb());
  assert.ok(!purgeExpiredTenants().purgedTenantIds.includes(tenant.id));
  assert.equal((await request("GET", "/trial/auth/me", owner.token)).status, 200);
  assert.equal((await request("POST", "/trial/auth/signup", null, { name: "Stranger", email: "stranger@outside.test",
    password, companyName: a.tenant.name, privacyAccepted: true })).status, 403);
  await request("POST", "/trial/auth/logout", owner.token);
  assert.equal((await request("POST", "/rfp-collab/create-workspace", c.token, { title: "Revoked" })).status, 401);
});
