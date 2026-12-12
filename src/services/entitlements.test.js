import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { resolveEntitlements } from "../../juno-backend/planPolicy.js";
import { availableAppFeatures, canOpenAppRoute } from "../features/proposal-manager/components/proposalManagerFeatures.js";
import { stashWorkspaceFileBytes, getWorkspaceFileBytes } from "../features/proposal-manager/services/proposalManagerStorage.js";
import API, { emailWorkspaceDocument, generateSlideDeck } from "./api.js";
import { canAccess, canCreateWorkspace } from "./entitlements.js";
import { printResponse } from "./printResponse.js";
import { startTabSession } from "./tabSessionManager.js";
import { scopedStorageKey, isScopedStorageEventKey } from "./tenantScopedStorage.js";
import { decideColorReview, persistTrialFeatureData } from "./trialFeatureApi.js";
import { applyVerifiedProfile, getTrialSession, normalizeEntitlements, setTrialSession, trialUserToRbacUser } from "./trialAuthSession.js";

function storage() {
  const map = new Map();
  return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) };
}
function signIn(plan, role = "Proposal Manager", extra = {}) {
  const tenant = { id: extra.tenantId || "tenant-a", name: "Example" };
  const user = { id: extra.id || "u1", role, tenantId: tenant.id, email: "example@test.invalid" };
  const entitlements = resolveEntitlements(plan === "trial" ? null : { plan, status: "active", ...extra.subscription }, user, tenant);
  const payload = { tenant, user, entitlements, token: `token-${tenant.id}-${user.id}` };
  localStorage.setItem("rbac_current_user", JSON.stringify(trialUserToRbacUser(payload)));
  return setTrialSession(payload);
}
const originalAdapter = API.defaults.adapter;
beforeEach(() => {
  const local = storage();
  vi.stubGlobal("localStorage", local);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { localStorage: local, sessionStorage: storage() }));
});
afterEach(() => { API.defaults.adapter = originalAdapter; vi.unstubAllGlobals(); });

describe("signed-in product access", () => {
  it.each([
    ["team", "Proposal Manager", true, false, false, false],
    ["professional", "Proposal Manager", true, true, true, false],
    ["professional", "writer", true, false, false, false],
    ["enterprise_pro", "project manager", true, false, false, true],
    ["enterprise_pro", "unrecognized", false, false, false, false],
    ["trial", "Proposal Manager", true, true, true, true],
  ])("%s / %s uses the backend's effective grants", (plan, role, base, price, approval, projects) => {
    signIn(plan, role);
    expect(canOpenAppRoute("/app/workspace")).toBe(base);
    expect(canOpenAppRoute("/APP/%70ricing/?foo=1")).toBe(price);
    expect(canOpenAppRoute("/app/project-workspace")).toBe(projects);
    expect(canAccess("approveReviews")).toBe(approval);
    expect(availableAppFeatures().some(f => f.route === "/app/pricing")).toBe(price);
    expect(canOpenAppRoute("/app/future-feature")).toBe(false);
  });
  it("keeps qualification but not professional scoring in Team navigation", () => {
    signIn("team");
    const nav = availableAppFeatures().map(f => f.route);
    expect(nav).toContain("/app/go-no-go");
    expect(nav).toContain("/app/compliance");
    expect(nav).not.toContain("/app/scoring");
    expect(nav).not.toContain("/app/bid-vault");
  });
  it("does not grant paid tools to a stale account, invalid policy, or signed-out user", () => {
    expect(canAccess("pricing")).toBe(false);
    const original = signIn("professional");
    for (const e of [null, { plan: "typo", features: ["pricing"] }, { plan: "professional", status: "inactive", features: ["pricing"] }, { plan: "team", features: {} }]) {
      expect(normalizeEntitlements(e)).toBeNull();
      setTrialSession({ ...original, entitlements: e });
      expect(canOpenAppRoute("/app/pricing")).toBe(false);
    }
    localStorage.removeItem("juno_trial_session");
    expect(canAccess("pricing")).toBe(false);
  });
  it("retains demo tools and existing demo storage after an explicit demo login", () => {
    const user = { id: "demo", role: "Proposal Manager" };
    localStorage.setItem("rbac_current_user", JSON.stringify(user));
    startTabSession(user);
    expect(canAccess("approveReviews")).toBe(true);
    expect(canOpenAppRoute("/app/compliance")).toBe(false);
    expect(scopedStorageKey("existing")).toBe("existing");
  });
  it("authenticates protected demo APIs on first use and switches to the account bearer after login", async () => {
    const calls = [];
    const server = createServer((req, res) => {
      calls.push([req.url, req.headers.authorization || ""]);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(req.url === "/rfp-collab/auth/login" ? { token: "cs_demo" } : { ok: true }));
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const oldBase = API.defaults.baseURL;
    try {
      API.defaults.baseURL = `http://127.0.0.1:${server.address().port}`;
      const demo = { id: "demo", role: "Proposal Manager" };
      localStorage.setItem("rbac_current_user", JSON.stringify(demo));
      startTabSession(demo);
      await API.get("/grants/test");
      await API.get("/calendar/events");
      const signed = signIn("team");
      await API.get("/grants/test");
      expect(calls).toEqual([
        ["/rfp-collab/auth/login", ""], ["/grants/test", "Bearer cs_demo"],
        ["/calendar/events", "Bearer cs_demo"], ["/grants/test", `Bearer ${signed.token}`],
      ]);
    } finally {
      API.defaults.baseURL = oldBase;
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  });
  it("checks workspace count, including zero and custom limits", () => {
    signIn("team");
    expect(canCreateWorkspace(null)).toBe(false);
    expect(canCreateWorkspace(0)).toBe(true);
    expect(canCreateWorkspace(1)).toBe(false);
    signIn("custom", "owner", { subscription: { limits: { maxWorkspaces: 3 } } });
    expect(canCreateWorkspace(2)).toBe(true);
    expect(canCreateWorkspace(3)).toBe(false);
  });
  it("isolates persisted keys, events and original file bytes across scopes", () => {
    signIn("professional");
    const key = scopedStorageKey("pricing");
    stashWorkspaceFileBytes("doc", { dataUrl: "private" });
    for (const [plan, role, extra] of [
      ["team", "Proposal Manager", {}], ["professional", "writer", {}],
      ["professional", "Proposal Manager", { id: "other" }], ["professional", "Proposal Manager", { tenantId: "other" }],
    ]) {
      signIn(plan, role, extra);
      expect(scopedStorageKey("pricing")).not.toBe(key);
      expect(isScopedStorageEventKey(key, "pricing")).toBe(false);
      expect(getWorkspaceFileBytes("doc")).toBeNull();
    }
  });
  it("applies a /me downgrade to signed-in state and ignores late or mismatched identities", () => {
    const before = signIn("enterprise_pro");
    const tenant = { id: before.tenantId, name: "Example" };
    const user = { ...before.user, role: "writer" };
    const data = { tenant, user, entitlements: resolveEntitlements({ plan: "team", status: "active" }, user, tenant) };
    const oldKey = scopedStorageKey("workspace");
    const next = applyVerifiedProfile(before.token, data);
    expect(next.entitlements.plan).toBe("team");
    expect(canOpenAppRoute("/app/award-management")).toBe(false);
    expect(scopedStorageKey("workspace")).not.toBe(oldKey);
    expect(JSON.parse(localStorage.getItem("rbac_current_user")).role).toBe("writer");
    expect(() => applyVerifiedProfile(before.token, { ...data, tenant: { id: "wrong" } })).toThrow("identity");
    signIn("professional", "owner", { id: "replacement" });
    expect(applyVerifiedProfile(before.token, data)).toBeNull();
    expect(getTrialSession().user.id).toBe("replacement");
  });
  it("blocks denied export and approval actions before any request", async () => {
    API.defaults.adapter = vi.fn();
    signIn("team");
    await expect(generateSlideDeck({})).rejects.toThrow("plan or role");
    await expect(decideColorReview("x", "signoff")).rejects.toThrow("plan or role");
    signIn("team", "unknown");
    await expect(emailWorkspaceDocument({ kind: "simple" })).rejects.toThrow("plan or role");
    expect(() => printResponse("x", "y")).toThrow("plan or role");
    expect(API.defaults.adapter).not.toHaveBeenCalled();
  });
  it("calls the dedicated approval action without supplying a signer identity", async () => {
    signIn("professional", "approver");
    const data = { pursuits: [] };
    API.defaults.adapter = vi.fn(async config => ({ config, status: 200, headers: {}, data: { data } }));
    await expect(decideColorReview("p/1", "withdraw")).resolves.toEqual(data);
    expect(API.defaults.adapter.mock.calls[0][0]).toMatchObject({
      method: "post", url: "/trial/features/colorReviews/p%2F1/withdraw", data: "{}",
    });
  });
  it("discards a stale read and does not send queued writes as the next account", async () => {
    signIn("professional");
    const resolvers = [];
    API.defaults.adapter = vi.fn(config => new Promise(resolve => resolvers.push(() => resolve({
      config, status: 200, headers: {}, data: { ok: true },
    }))));
    const reading = API.get("/trial/features/pricing");
    const writing = persistTrialFeatureData("pricing", { v: 1 });
    await persistTrialFeatureData("pricing", { v: 2 });
    signIn("team", "writer", { id: "other" });
    resolvers.forEach(resolve => resolve());
    await expect(reading).rejects.toMatchObject({ code: "account_changed" });
    await expect(writing).resolves.toBeNull();
    expect(API.defaults.adapter).toHaveBeenCalledTimes(2);
    expect(getTrialSession().user.id).toBe("other");
  });
});
