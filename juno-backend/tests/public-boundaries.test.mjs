import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import express from "express";
import auth from "../trial/trialRoutes.js";
import { attachTrialContext, meterTrialAi } from "../trial/authMiddleware.js";
import { aiSettingsRouter, instrumentOpenAiForTrialSettings } from "../trial/aiUsageTelemetry.js";
import { createTrialTenant, createSession, ensurePermanentWalkthroughAccount, findTenantById, getTenantStatus, getUsageSnapshot, getWalkthroughCredentials } from "../trial/tenantStore.js";
import { saveCustomSubscription } from "../subscriptionLedger.js";
import { registerSubscriptionRoutes } from "../subscriptionRoutes.js";
import { getOrCreateGrantBrief, purgeGrantBriefs, readCachedBrief } from "../grantBriefService.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "juno-public-"));
process.env.TRIAL_DATA_PATH = path.join(tmp, "trial.json");
process.env.JUNO_SUBSCRIPTION_LEDGER_PATH = path.join(tmp, "billing.json");
process.once("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));

test("both deployable samples cannot bill or disclose historical usage", async t => {
  process.env.OPENAI_API_KEY = "test-key";
  process.env.ACCESS_CODE = "old-code";
  process.env.ADMIN_TOKEN = "private-operator";
  const outbound = t.mock.method(globalThis, "fetch", () => { throw Error("unexpected outbound request"); });
  for (const dir of ["website", "_workspace12-review/juno-workspace"]) {
    const root = new URL(`../../${dir}/`, import.meta.url);
    const { default: copilot } = await import(new URL("netlify/functions/copilot.mjs", root));
    const { default: usage } = await import(new URL("netlify/functions/ai-usage.mjs", root));
    const headers = { "x-juno-code": "old-code", "x-juno-ws": "customer", authorization: "Bearer not-admin" };
    const req = (url, method = "GET", h = headers) => new Request("https://example.test/" + url, { method, headers: h });
    assert.deepEqual(await copilot(req("api/copilot")).json(), { ok: false, mode: "sample" });
    assert.equal(copilot(req("api/copilot", "POST")).status, 403);
    for (const q of ["ws=customer", "ws=_all", "all=1"]) assert.equal((await usage(req("api/ai-usage?" + q))).status, 401);
    assert.equal((await usage(req("api/ai-usage?month=no", "GET", { authorization: "Bearer private-operator" }))).status, 400);
    const html = fs.readFileSync(new URL(dir === "website" ? "workspace/index.html" : "index.html", root), "utf8");
    assert.doesNotMatch(html, /fetch\(['"]\/api\/copilot|\.use\(['"]sample['"]\)/);
    for (const match of html.matchAll(/<script>([\s\S]*?)<\/script>/gi)) new vm.Script(match[1]);
  }
  assert.equal(outbound.mock.callCount(), 0);
});

test("registration and quote receipt distinguishes failure from acceptance", async () => {
  const site = fs.readFileSync(new URL("../../website/index.html", import.meta.url), "utf8");
  for (const match of site.matchAll(/<script>([\s\S]*?)<\/script>/gi)) new vm.Script(match[1]);
  const body = site.match(/async function submitRegistrationForm\(body\)[\s\S]*?(?=\n  function pay)/)[0];
  for (const [fetch, ok] of [[async () => Response.json({}), true], [async () => Response.error(), false], [async () => { throw Error(); }, false]]) {
    assert.equal(await vm.runInNewContext(`(${body})("test")`, { fetch, AbortSignal }), ok);
  }
});

test("live AI requires metered context; only real dispatched operations consume quota", async t => {
  process.env.NODE_ENV = "production"; process.env.TRIAL_DEV_EMAIL_LINKS = "true"; delete process.env.RESEND_API_KEY;
  const owner = createTrialTenant({ companyName: "Isolated", email: "one@iso.test", password: "examplepass1!" });
  const { token } = createSession(owner.user, owner.tenant);
  saveCustomSubscription(owner.tenant.id, { status: "active", features: [], limits: { aiMonthlyLimit: 1 } });
  const demo = ensurePermanentWalkthroughAccount();
  const upstream = t.mock.fn(async () => ({ usage: { prompt_tokens: 4, completion_tokens: 2 } }));
  const provider = instrumentOpenAiForTrialSettings({ chat: { completions: { create: upstream } } });
  const dispatch = () => provider.chat.completions.create({ messages: [] });
  await assert.rejects(dispatch, { code: "ai_scope_required" });
  const app = express(); app.use(express.json(), attachTrialContext); app.use("/auth", auth);
  app.use("/settings", aiSettingsRouter); registerSubscriptionRoutes(app);
  app.post("/ai", meterTrialAi, async (req, res) => {
    if (req.body?.cached) return res.json({ cached: true });
    await dispatch(); await dispatch(); return res.status(502).json({ downstream: "failed" });
  });
  const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const request = (url, body, bearer, method = "POST") => fetch(`http://127.0.0.1:${server.address().port}${url}`, {
    method, headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const login = await (await request("/auth/login", getWalkthroughCredentials())).json();
  assert.ok(login.token); assert.equal((await request("/ai", {}, login.token)).status, 403);
  assert.equal((await request("/billing/checkout", {}, login.token)).status, 403);
  assert.equal((await request("/ai", {})).status, 403);
  assert.equal((await request("/ai", { cached: true }, token)).status, 200);
  assert.equal(upstream.mock.callCount(), 0); assert.equal(getUsageSnapshot(owner.tenant).month, 0);
  const statuses = await Promise.all([request("/ai", {}, token), request("/ai", {}, token)]);
  assert.deepEqual(statuses.map(r => r.status).sort(), [429, 502]);
  assert.equal(upstream.mock.callCount(), 2); assert.equal(getUsageSnapshot(owner.tenant).month, 1);
  await request("/settings", {}, token, "DELETE");
  const usage = await (await request("/settings/usage", null, token, "GET")).json();
  assert.equal(usage.tokens, 12); assert.equal(usage.allowance, null); assert.equal(usage.requestQuota.monthRemaining, 0);
  assert.equal((await request("/auth/forgot-password", { email: owner.user.email })).status, 503);
  const signup = await request("/auth/signup", { email: "unverified@new.test", password: "examplepass1!", name: "One", companyName: "New Org", privacyAccepted: true });
  assert.equal(signup.status, 503); assert.equal((await signup.json()).confirmUrl, undefined);
  saveCustomSubscription(demo.tenantId, { status: "active", features: [], limits: {} });
  assert.equal(getTenantStatus(findTenantById(demo.tenantId)).ok, false);
});

test("caller-supplied grant briefs cannot cross organizations, even with identical keys", async () => {
  const fake = { chat: { completions: { create: async () => ({ choices: [{ message: { content: "{}" } }] }) } } };
  const payload = { source: "grants", opportunityId: "123", opportunity: { title: "Private review" } };
  const { brief } = await getOrCreateGrantBrief(fake, payload, "tenant-a");
  assert.equal(readCachedBrief(brief.key, "tenant-a").key, brief.key);
  assert.equal(readCachedBrief(brief.key, "tenant-b"), null);
  assert.equal(readCachedBrief(brief.key, "demo"), null);
  purgeGrantBriefs("tenant-a"); assert.equal(readCachedBrief(brief.key, "tenant-a"), null);
});
