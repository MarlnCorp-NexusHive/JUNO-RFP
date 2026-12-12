import { getTenantFeature } from "./trial/featureStore.js";
import { resolveCollabToken } from "./collaboration/store.js";
import { hasCapability } from "./planPolicy.js";
import { assertAiQuota, recordAiUsage } from "./trial/tenantStore.js";
import { createChatCompletion } from "./utils/openaiSafe.js";

export const SAGE_ASSISTANT_NAME = "Sage Assistant";

export const APP_KNOWLEDGE = [
  {
    id: "nav",
    title: "Finding your way",
    route: "/app/home",
    keywords: ["navigate", "navigation", "menu", "sidebar", "home", "where", "find", "guided", "classic"],
    text: "The left sidebar is the main map. Home opens four work areas: Find, Respond, Manage, and Account. Guided mode shows the tools for the area you are in. Classic mode lists every tool your plan and role can open. If a page says access is unavailable, the plan or role does not include it.",
  },
  {
    id: "grants",
    title: "Find grants",
    route: "/app/grants",
    keywords: ["grant", "grants.gov", "foundation", "opportunity", "search", "fit score", "shortlist", "sam"],
    text: "Find grants searches federal Grants.gov opportunities, private foundations, and related contract sources. Open a result to read the fit, save it, and move it toward a pursuit. Shortlisted opportunities stay available for the pipeline and Source Docs.",
  },
  {
    id: "pipeline",
    title: "Grant pipeline",
    route: "/app/grant-pipeline",
    keywords: ["pipeline", "stage", "researching", "awarded", "deadline", "due"],
    text: "Grant pipeline tracks opportunities from researching through awarded. Each row has a funder, due date, stage, and owner. An awarded opportunity can become a post-award project when the plan includes project workspace.",
  },
  {
    id: "source",
    title: "Source Docs",
    route: "/app/source-docs",
    keywords: ["source", "document", "upload", "solicitation", "nofo", "rfp file", "synopsis"],
    text: "Source Docs holds the solicitation and reference files for a pursuit. Upload the RFP or NOFO, then open a synopsis when Sage has read the file. Those documents feed the compliance matrix, drafts, and scoring.",
  },
  {
    id: "workspace",
    title: "Proposal workspace",
    route: "/app/workspace",
    keywords: ["workspace", "draft", "compliance matrix", "proposal", "section", "write", "export", "word", "pdf"],
    text: "The proposal workspace is where the response is written. Build the compliance matrix from the solicitation, draft sections from the approved content library, comment with the team, and export Word or PDF. A person reviews the draft before it leaves the platform.",
  },
  {
    id: "content",
    title: "Content library",
    route: "/app/content-hub",
    keywords: ["content", "library", "boilerplate", "approved", "reuse", "past performance"],
    text: "The content library stores approved answers and reusable proposal language. Drafts should cite this library so the team reuses language that has already been reviewed.",
  },
  {
    id: "collab",
    title: "RFP collaboration",
    route: "/app/rfp-collaboration",
    keywords: ["assign", "question", "collaborat", "reviewer", "writer", "activity"],
    text: "RFP collaboration assigns solicitation questions to teammates, collects drafts, and keeps a review trail. Open a workspace to see assignments, submissions, and the activity for that pursuit.",
  },
  {
    id: "reviews",
    title: "Color-team reviews",
    route: "/app/color-reviews",
    keywords: ["color", "blue", "pink", "red", "green", "gold", "review", "sign-off", "approver", "gate"],
    text: "Color-team reviews run Blue, Pink, Red, Green, and Gold gates. Reviewers score the draft and log findings. An Approver signs off when the gate is ready. Green is the pricing gate and Gold is executive sign-off. This is on Professional and higher plans.",
  },
  {
    id: "pricing",
    title: "Pricing and the pricing firewall",
    route: "/app/pricing",
    keywords: ["pricing", "price", "rate", "firewall", "cost", "volume"],
    text: "Pricing holds labor rates, volumes, and cost lines for the proposal. The pricing volume is separated by default. Pricing managers, finance, and proposal managers can open it. Other roles do not see those figures unless a manager grants access.",
  },
  {
    id: "gonogo",
    title: "Go / No-Go and scoring",
    route: "/app/go-no-go",
    keywords: ["go", "no-go", "qualify", "score", "win", "loss", "leaderboard"],
    text: "Go / No-Go qualifies an opportunity before the team commits to a bid. Scoring and the win/loss leaderboard sit with Manage. Use them to record why a pursuit was pursued or declined.",
  },
  {
    id: "postaward",
    title: "After the award",
    route: "/app/project-workspace",
    keywords: ["award", "project", "kanban", "gantt", "budget", "task", "post-award", "report"],
    text: "Enterprise Pro adds post-award work. Award management shows the portfolio. Project workspace runs tasks on a board, list, calendar, and Gantt, with budgets and funder reports. The floating calendar and the full meetings calendar show upcoming dates.",
  },
  {
    id: "widgets",
    title: "Floating tools",
    route: "/app/home",
    keywords: ["calendar", "activity", "widget", "floating", "sage", "assistant", "chat"],
    text: "The bottom corner holds three tools. Calendar shows upcoming dates. Activity log shows what you and the team just did. Sage Assistant answers questions about JunoRFP and the work in this workspace. Ask how to do a task, where a feature lives, or what a record in this workspace means.",
  },
  {
    id: "account",
    title: "Account, roles, and Sage usage",
    route: "/app/settings",
    keywords: ["settings", "role", "permission", "team", "usage", "limit", "login", "profile"],
    text: "Settings holds profile, branding, and notifications. User management is where an administrator sets roles. Sage usage and limits are visible in the workspace when Sage is included. If a limit is reached, wait for the reset or ask an administrator.",
  },
];

const GENERIC_NAMES = /^(proposal manager|super admin|marketing head|director|dean|hod|professor)$/i;

export function spokenName(user = {}) {
  const raw = String(user.name || user.displayName || "").trim();
  if (raw && !GENERIC_NAMES.test(raw)) return raw.split(/\s+/)[0];
  const local = String(user.email || "").split("@")[0].replace(/[._-]+/g, " ").trim();
  if (local) {
    const bit = local.split(/\s+/)[0];
    return bit.charAt(0).toUpperCase() + bit.slice(1);
  }
  return raw.split(/\s+/)[0] || "there";
}

function clip(value, max = 80) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function take(list, n) {
  return Array.isArray(list) ? list.slice(0, n) : [];
}

export function buildWorkspaceBrief(features, { canSeePricing = false } = {}) {
  const data = features && typeof features === "object" ? features : {};
  const pipeline = take(data.grantPipeline?.items || data.pipeline, 12).map((item) => ({
    name: clip(item?.name),
    funder: clip(item?.funder, 60),
    stage: clip(item?.stage, 24),
    due: clip(item?.due, 12),
    owner: clip(item?.owner, 40),
    ...(canSeePricing && item?.req ? { requested: Number(item.req) || 0 } : {}),
  }));
  const projects = take(data.projectWorkspace?.projects || data.projects, 8).map((item) => ({
    name: clip(item?.name),
    kind: clip(item?.kind, 20),
    funder: clip(item?.funder, 60),
    end: clip(item?.end, 12),
  }));
  const tasks = take(data.projectWorkspace?.tasks || data.tasks, 12)
    .filter((item) => item && item.status !== "done")
    .map((item) => ({
      title: clip(item?.title),
      status: clip(item?.status, 16),
      due: clip(item?.due, 12),
      owner: clip(item?.owner, 40),
    }));
  const reviews = take(data.colorReviews?.pursuits || data.reviews, 8).map((item) => ({
    name: clip(item?.name || item?.title),
    gate: clip(item?.gate || item?.currentGate, 20),
    status: clip(item?.status, 24),
  }));
  const docs = take(data.sourceDocs?.docs || data.docs, 8).map((item) => clip(item?.name || item?.title || item));
  const library = take(data.contentHub?.qaLibrary || data.library, 6).map((item) => clip(item?.question || item?.title || item?.q, 100));
  const pricing = canSeePricing
    ? {
        rates: take(data.pricing?.laborRates, 6).map((item) => clip(item?.role || item?.name, 40)),
        lines: take(data.pricing?.lineItems, 6).length,
      }
    : null;
  return { pipeline, projects, tasks, reviews, docs, library, pricing };
}

export function tenantWorkspace(tenantId, entitlements) {
  if (!tenantId) return buildWorkspaceBrief({});
  const keys = ["grantPipeline", "projectWorkspace", "colorReviews", "sourceDocs", "contentHub", "pricing"];
  const features = {};
  for (const key of keys) features[key] = getTenantFeature(tenantId, key)?.data || {};
  return buildWorkspaceBrief(features, { canSeePricing: hasCapability(entitlements, "pricing") });
}

function knowledgeText() {
  return APP_KNOWLEDGE.map((item) => `${item.title} (${item.route}): ${item.text}`).join("\n");
}

export function guideAnswer({ question, name, workspace, route }) {
  const q = String(question || "").toLowerCase();
  const ranked = APP_KNOWLEDGE.map((item) => ({
    item,
    score: item.keywords.reduce((sum, word) => sum + (q.includes(word) ? 1 : 0), 0),
  })).sort((a, b) => b.score - a.score);
  const best = ranked[0]?.score ? ranked[0].item : APP_KNOWLEDGE.find((item) => item.id === "widgets");
  const facts = [];
  if (workspace?.pipeline?.length) {
    facts.push(`Open pipeline items: ${workspace.pipeline.map((item) => `${item.name}${item.due ? ` due ${item.due}` : ""}`).join("; ")}.`);
  }
  if (workspace?.tasks?.length) {
    facts.push(`Open tasks: ${workspace.tasks.map((item) => `${item.title}${item.due ? ` due ${item.due}` : ""}`).join("; ")}.`);
  }
  const where = route ? ` You are on ${route}.` : "";
  return `${name}, ${best.text} Open ${best.title} at ${best.route}.${where}${facts.length ? ` ${facts.join(" ")}` : ""}`;
}

export function buildAssistMessages({ name, role, plan, features, route, workspace, history, question }) {
  const system = [
    `You are ${SAGE_ASSISTANT_NAME}, the in-app guide for JunoRFP.`,
    `The person you are helping is ${name}. Address them as ${name} in every reply, naturally, at least once.`,
    "Answer questions about this application: navigation, features, how to complete work, and the workspace facts supplied below.",
    "Use only the product guide and workspace facts. If a detail is not there, say so and point to the page that would hold it.",
    "Do not invent deadlines, scores, prices, or records.",
    "If a feature is missing from the available features list, say this plan or role does not include it.",
    "Reply in the language the person used. Keep the answer practical, with short steps when they ask how to do something.",
    `Role: ${role || "member"}. Plan: ${plan || "workspace"}.`,
    `Available features: ${(features || []).join(", ") || "none listed"}.`,
    `Current page: ${route || "/app/home"}.`,
    `Product guide:\n${knowledgeText()}`,
    `Workspace facts:\n${JSON.stringify(workspace || {})}`,
  ].join("\n");
  const prior = Array.isArray(history) ? history.slice(-8) : [];
  const messages = [{ role: "system", content: system }];
  for (const turn of prior) {
    const roleName = turn?.role === "assistant" ? "assistant" : "user";
    const content = clip(turn?.content, 1500);
    if (content) messages.push({ role: roleName, content });
  }
  messages.push({ role: "user", content: clip(question, 2000) });
  return messages;
}

function bearer(req) {
  const header = req.headers.authorization || "";
  const match = String(header).match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

export function speakerForRequest(req) {
  if (req.trialUser) return req.trialUser;
  return resolveCollabToken(bearer(req)) || {};
}

function liveAiAllowed(req) {
  const tenant = req.trialTenantFull;
  return Boolean(tenant && !tenant.permanent && !tenant.neverExpires && !tenant.walkthrough);
}

export function registerSageAssistantRoutes(app, openai) {
  app.post("/sage/assist", async (req, res) => {
    const question = String(req.body?.question || "").trim();
    if (!question) return res.status(400).json({ error: "Ask a question about JunoRFP." });
    if (question.length > 2000) return res.status(400).json({ error: "Please shorten the question." });

    const speaker = speakerForRequest(req);
    const name = spokenName(speaker);
    const entitlements = req.entitlements || req.demoAccess || null;
    const route = String(req.body?.route || "").startsWith("/app") ? String(req.body.route).slice(0, 120) : "";
    const workspace = req.tenantId
      ? tenantWorkspace(req.tenantId, entitlements)
      : buildWorkspaceBrief(req.body?.workspace || {}, { canSeePricing: hasCapability(entitlements, "pricing") });

    if (!liveAiAllowed(req) || !openai?.chat?.completions?.create) {
      return res.json({
        name: SAGE_ASSISTANT_NAME,
        spokenName: name,
        answer: guideAnswer({ question, name, workspace, route }),
        source: "guide",
      });
    }

    const quota = assertAiQuota(req.trialTenantFull);
    if (!quota.ok) return res.status(429).json({ error: quota.message, code: quota.code, usage: quota.usage });

    try {
      const completion = await createChatCompletion(openai, {
        model: "gpt-4.1",
        temperature: 0.2,
        messages: buildAssistMessages({
          name,
          role: speaker.role || entitlements?.role,
          plan: entitlements?.plan,
          features: entitlements?.features || [],
          route,
          workspace,
          history: req.body?.history,
          question,
        }),
      }, { logLabel: "sage-assistant" });
      recordAiUsage(req.trialTenantFull.id, 1);
      const answer = String(completion?.choices?.[0]?.message?.content || "").trim();
      if (!answer) return res.status(502).json({ error: "Sage Assistant could not finish that answer. Try again." });
      const addressed = answer.toLowerCase().includes(name.toLowerCase()) ? answer : `${name}, ${answer}`;
      return res.json({ name: SAGE_ASSISTANT_NAME, spokenName: name, answer: addressed, source: "sage" });
    } catch (err) {
      const status = err?.statusCode || err?.status || 502;
      return res.status(status === 429 ? 429 : 502).json({
        error: err?.message || "Sage Assistant could not finish that answer. Try again.",
        code: err?.code,
      });
    }
  });
}
