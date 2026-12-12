// Real browser, Vite UI, Express API, disposable account/ledger/feature stores.
// External AI and Stripe are fixtures. The real Netlify checkout handler runs locally.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fork } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../../", import.meta.url));
const zip = createRequire(path.join(root, "juno-backend/package.json"))("jszip");
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "juno-browser-"));
const backend = path.join(tmp, "backend");
const pass = "Browser-fixture-only-7!";
const answer = "Browser fixture response. Our delivery team will document progress, review milestones, and verify measurable results for this proposal. ".repeat(4);
const ai = http.createServer((req, res) => {
  req.resume();
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: answer } }], usage: { total_tokens: 80 } }));
});
let api, vite, browser, base;
const failures = [];
try {
  await fs.cp(path.join(root, "juno-backend"), backend, {
    recursive: true,
    filter: async p => !["data", "node_modules", "tests", "scripts", "uploads"].includes(path.basename(p)) &&
      ((await fs.stat(p)).isDirectory() || p.endsWith(".js") || path.basename(p) === "package.json"),
  });
  await fs.symlink(path.join(root, "juno-backend/node_modules"), path.join(backend, "node_modules"), "junction");
  await fs.symlink(path.join(root, "node_modules"), path.join(tmp, "node_modules"), "junction");
  await fs.mkdir(path.join(backend, "data"));
  ai.listen(0, "127.0.0.1");
  await once(ai, "listening");
  api = fork(fileURLToPath(new URL("fixture-server.mjs", import.meta.url)), [], {
    cwd: backend, silent: true,
    env: { ...Object.fromEntries(["PATH", "SystemRoot", "TEMP", "TMP", "HOME", "USERPROFILE"].filter(k => process.env[k]).map(k => [k, process.env[k]])),
      NODE_ENV: "test", OPENAI_API_KEY: "local-fixture", OPENAI_BASE_URL: `http://127.0.0.1:${ai.address().port}/v1`,
      WALKTHROUGH_EMAIL: "walkthrough@example.test", WALKTHROUGH_PASSWORD: pass,
      TRIAL_DATA_PATH: path.join(backend, "data/trial.json"), JUNO_SUBSCRIPTION_LEDGER_PATH: path.join(backend, "data/ledger.json"),
    },
  });
  let log = "";
  const capture = b => { log = (log + b).slice(-6000); };
  api.stdout.on("data", capture); api.stderr.on("data", capture);
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(`Fixture startup timeout: ${log}`)), 45000);
    api.once("message", m => { clearTimeout(timer); resolve(m.port); });
    api.once("exit", code => { clearTimeout(timer); reject(Error(`Fixture exited ${code}: ${log}`)); });
  });
  process.env.VITE_BACKEND_PROXY_TARGET = `http://127.0.0.1:${port}`;
  vite = await createServer({ root, envDir: tmp, mode: "e2e", logLevel: "error", cacheDir: path.join(tmp, ".vite"), server: {
    host: "127.0.0.1", port: 0, hmr: false, watch: null,
  } });
  await vite.listen();
  base = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const exe = [process.env.CHROMIUM_PATH, chromium.executablePath(),
    "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(p => p && existsSync(p));
  assert.ok(exe, "Install Chromium or set CHROMIUM_PATH.");
  browser = await chromium.launch({ executablePath: exe, headless: true });

  async function scenario(account, fn) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(account)) return;
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: "block" });
    await ctx.route(/^https?:\/\//, r => new URL(r.request().url()).origin === base ? r.continue() : r.abort());
    const p = await ctx.newPage();
    p.setDefaultTimeout(18000);
    p.setDefaultNavigationTimeout(90000);
    const errors = [];
    p.on("pageerror", e => errors.push(e.message));
    try {
      await p.goto(base + "/login", { waitUntil: "domcontentloaded" });
      await p.getByRole("button", { name: "Got it" }).click({ timeout: 90000 });
      const demo = account === "demo";
      await p.locator("form input[type=text]").fill(demo ? "proposal_manager" : `${account}@example.test`);
      await p.locator("form input[type=password]").fill(demo ? "Proposal_manager@2026" : pass);
      await p.locator("button[type=submit]").click();
      await p.waitForURL(/\/app\//);
      await p.getByTitle(/switch to classic/i).click();
      await fn(p);
      assert.deepEqual(errors, [], "Uncaught browser errors");
      console.log(`PASS ${account}`);
    } catch (e) {
      failures.push(account);
      console.error(`FAIL ${account}: ${e.message}\nURL ${p.url()}\n${errors.join("\n")}\n${(await p.locator("body").innerText().catch(() => "")).slice(-2100)}`);
    } finally { await ctx.close(); }
  }
  const go = (p, route) => p.goto(`${base}/app/${route}`, { waitUntil: "domcontentloaded" });
  async function billing(p, label) {
    await go(p, "settings");
    await p.getByRole("tab", { name: "Plan & billing" }).click();
    await p.getByText("Current plan:", { exact: false }).filter({ hasText: label }).waitFor();
  }
  const apiCall = (p, url, method = "GET", data) => p.evaluate(async ({ url, method, data }) => {
    const r = await fetch(url, { method, headers: { authorization: `Bearer ${JSON.parse(localStorage.juno_trial_session).token}`,
      "content-type": "application/json" }, body: JSON.stringify(data) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  }, { url, method, data });
  async function office(p, name, entry) {
    const [download] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name }).click()]);
    const archive = await zip.loadAsync(await fs.readFile(await download.path()));
    assert.ok(archive.file(entry), `Missing ${entry}`);
  }
  async function exports(p, slides) {
    await go(p, "content-hub");
    const question = p.getByPlaceholder("e.g. What is an RFP?");
    await question.fill("Browser fixture proposal");
    await question.locator("xpath=ancestor::form").locator("button[type=submit]").click();
    await office(p, "Download Word Document", "word/document.xml");
    // Replace only the interactive OS print dialog; render the real print DOM with Chromium.
    await p.evaluate(() => {
      const open = window.open.bind(window);
      window.open = (...args) => {
        const w = open(...args);
        // Chrome fires afterprint during printToPDF; keep the target alive until the bytes return.
        w.addEventListener("afterprint", event => event.stopImmediatePropagation(), true);
        w.print = () => { w.document.documentElement.dataset.printRequested = "yes"; };
        return w;
      };
    });
    const [popup] = await Promise.all([p.waitForEvent("popup"), p.getByRole("button", { name: "Print / Save as PDF" }).click()]);
    await popup.locator('html[data-print-requested="yes"]').waitFor();
    await popup.getByText(answer.trim(), { exact: true }).waitFor();
    assert.equal((await popup.pdf()).subarray(0, 5).toString(), "%PDF-");
    await popup.close();
    if (slides) await office(p, "Generate slide deck", "ppt/presentation.xml");
    else {
      assert.equal(await p.getByRole("button", { name: "Generate slide deck" }).count(), 0);
      assert.equal((await apiCall(p, "/generate-slide-deck", "POST", { content: answer })).status, 403);
    }
  }
  for (const [plan, pro] of [["team", false], ["professional", true]]) {
    await scenario(plan, async p => {
      const nav = p.locator("aside nav").first();
      await nav.getByTitle("Grant pipeline").waitFor();
      for (const title of ["Color Reviews", "Pricing", "Scoring", "Win Slide"])
        assert.equal(await nav.getByTitle(title, { exact: true }).count(), +pro, title);
      assert.equal((await apiCall(p, "/trial/features/grantPipeline/missing/project", "POST", {})).status, 403);
      await go(p, "project-workspace");
      await p.getByRole("heading", { name: "Access unavailable" }).waitFor();
      await go(p, "color-reviews");
      if (!pro) await p.getByRole("heading", { name: "Access unavailable" }).waitFor();
      else {
        const path = "/trial/features/colorReviews";
        const email = `${plan}@example.test`;
        await p.getByRole("button", { name: `Sign off as ${email}` }).click();
        await p.getByRole("button", { name: "Withdraw approval" }).waitFor();
        const signed = (await apiCall(p, path)).body.data.pursuits[0];
        assert.equal(signed.approval.by, email); assert.ok(signed.approval.userId);
        // Leave an unsigned fixture for the reviewer case.
        await p.getByRole("button", { name: "Withdraw approval" }).click();
        await p.getByRole("button", { name: `Sign off as ${email}` }).waitFor();
      }
      await exports(p, pro);
      await billing(p, pro ? "Professional" : "Team");
      const panel = p.locator("section").filter({ hasText: "Current plan:" }).last();
      await panel.getByRole("button", { name: "Refresh permissions" }).waitFor();
      await panel.getByText(/change or cancel your existing subscription/i).waitFor();
      assert.equal(await panel.getByRole("button", { name: /Stripe Checkout/ }).count(), 0);
      assert.equal((await apiCall(p, "/billing/checkout", "POST", { plan: "enterprise_pro", period: "monthly" })).status, 409);
    });
  }
  await scenario("reviewer", async p => {
    await go(p, "color-reviews");
    const sign = p.getByRole("button", { name: /Sign off as/ });
    await sign.waitFor(); assert.ok(await sign.isDisabled());
    assert.equal((await apiCall(p, "/billing/checkout", "POST", { plan: "team", period: "annual" })).status, 403);
  });
  await scenario("enterprise_pro", async p => {
    // A project saved by another colleague will not be in this fresh browser's cache.
    const workspacePath = "/trial/features/projectWorkspace";
    assert.equal((await apiCall(p, workspacePath, "PUT", { data: { projects: [
      { id: "proj_existing", name: "Existing colleague project" },
    ], tasks: [], updates: [], freshReset: true } })).status, 200);
    await go(p, "grant-pipeline");
    await p.getByRole("button", { name: "Add opportunity" }).click();
    await p.getByPlaceholder("Grant or RFP name").fill("Browser fixture award");
    await p.getByPlaceholder("250000").fill("12000");
    await p.locator("form select").filter({ has: p.locator("option[value=awarded]") }).selectOption("awarded");
    await p.getByRole("button", { name: "Save", exact: true }).click();
    await p.getByRole("button", { name: "Create project from award" }).click();
    await p.waitForURL(/\/app\/project-workspace$/);
    await p.getByText("Browser fixture award", { exact: true }).first().waitFor();
    await go(p, "grant-pipeline"); await p.getByRole("link", { name: "Open project", exact: true }).waitFor();
    const award = (await apiCall(p, "/trial/features/grantPipeline")).body.data.items[0];
    const retry = await apiCall(p, `/trial/features/grantPipeline/${award.id}/project`, "POST", {});
    assert.equal(retry.status, 200); assert.equal(retry.body.projectId, award.pid);
    const project = (await apiCall(p, "/trial/features/projectWorkspace")).body.data.projects;
    assert.equal(project.length, 2, "Conversion must preserve server projects missing from this browser's cache");
    assert.ok(project.some(row => row.id === "proj_existing"));
    assert.equal(award.pid, project.find(row => row.name === "Browser fixture award").id);
  });
  for (const [name, other, limit] of [["crm", "erp", 9], ["erp", "crm", 17]]) {
    await scenario(name, async p => {
      await billing(p, "Custom"); await p.getByText("Permissions included for your role").click();
      await p.getByText(`${name} Integration`, { exact: true }).waitFor();
      assert.equal(await p.getByText(`${other} Integration`, { exact: true }).count(), 0);
      await p.getByText(`ai Monthly Limit: ${limit}`, { exact: true }).waitFor();
    });
  }
  for (const name of ["trial", "walkthrough"]) await scenario(name, async p => {
    await billing(p, name === "trial" ? "Trial" : "Walkthrough");
    const purchase = p.getByRole("button", { name: "Continue to Stripe Checkout" });
    if (name === "trial") {
      await p.getByLabel(/subscription plan/i).selectOption("professional");
      await p.getByLabel(/billing period/i).selectOption("annual");
      let calls = 0;
      p.on("request", r => { if (r.url() === `${base}/billing/checkout`) calls++; });
      await purchase.click();
      await p.getByRole("alert").filter({ hasText: "Could not open Stripe Checkout" }).waitFor();
      await p.route("https://checkout.stripe.com/c/pay/fixture", r => r.fulfill({ contentType: "text/html", body: "Offline hosted checkout fixture" }));
      // Dispatch two clicks before React commits; the synchronous submit lock rejects the second.
      await purchase.evaluate(el => { el.click(); el.click(); });
      await p.waitForURL("https://checkout.stripe.com/c/pay/fixture");
      assert.equal(calls, 2, "one failed submit and exactly one retry");
    } else {
      assert.equal(await purchase.count(), 0);
      assert.equal((await apiCall(p, "/billing/checkout", "POST", { plan: "team", period: "monthly" })).status, 403);
    }
    await go(p, "grant-pipeline"); await p.getByRole("button", { name: "Add opportunity" }).waitFor();
  });
  await scenario("trial-writer", async p => {
    await billing(p, "Trial");
    await p.getByText("Ask your organization manager to start checkout.").waitFor();
    assert.equal(await p.getByRole("button", { name: /Stripe Checkout/ }).count(), 0);
    assert.equal((await apiCall(p, "/billing/checkout", "POST", { plan: "professional", period: "annual" })).status, 403);
  });
  await scenario("demo", async p => {
    await go(p, "grant-pipeline"); await p.getByRole("button", { name: "Add opportunity" }).waitFor();
    assert.ok(await p.locator("article[draggable]").count() > 0);
    assert.equal(await p.evaluate(() => localStorage.getItem("juno_trial_session")), null);
    await go(p, "settings"); await p.getByRole("tab", { name: "Plan & billing" }).click();
    assert.equal(await p.getByRole("button", { name: "Continue to Stripe Checkout" }).count(), 0);
  });
  assert.deepEqual(failures, [], "Browser scenarios failed");
} finally {
  await browser?.close();
  await vite?.close();
  if (api && api.exitCode === null && api.signalCode === null) { const stopped = once(api, "exit"); api.kill(); await stopped; }
  ai.closeAllConnections(); ai.close();
  await fs.rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
