// Historical Netlify telemetry; both single-workspace and aggregate reads are operator-only.
import { createHash, timingSafeEqual } from "node:crypto";
const digest = value => createHash("sha256").update(value).digest();
const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const budgetFor = ws => { let o = {}; try { o = JSON.parse(process.env.AI_BUDGETS_JSON || "{}"); } catch {} return Number(o?.[ws] ?? process.env.AI_DEFAULT_BUDGET_USD ?? 250); };
export default async function usage(req) {
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  const token = /^Bearer (\S+)$/i.exec(req.headers.get("authorization") || "")?.[1];
  if (!process.env.ADMIN_TOKEN || !token || !timingSafeEqual(digest(token), digest(process.env.ADMIN_TOKEN)))
    return json({ error: "unauthorized" }, 401);
  const query = new URL(req.url).searchParams;
  const month = query.get("month") || new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return json({ error: "bad_month" }, 400);
  const { getStore } = await import("@netlify/blobs");
  const st = getStore({ name: "ai-usage", consistency: "strong" });
  if (query.get("all")) {
    const { blobs } = await st.list({ prefix: `${month}:` }); const rows = Object.create(null);
    for (const b of blobs) {
      const ws = b.key.slice(month.length + 1);
      rows[ws] = { ...await st.get(b.key, { type: "json" }), cap: ws === "_all" ? Number(process.env.AI_GLOBAL_BUDGET_USD || 2500) : budgetFor(ws) };
    }
    return json({ month, workspaces: rows });
  }
  const ws = query.get("ws") || "default";
  if (!/^[a-z0-9_-]{1,40}$/i.test(ws)) return json({ error: "bad_workspace" }, 400);
  const v = await st.get(`${month}:${ws}`, { type: "json" }) || { tokens: 0, calls: 0, cost: 0 };
  return json({ month, workspace: ws, tokens: v.tokens, calls: v.calls, cost: Math.round(v.cost * 100) / 100, cap: budgetFor(ws) });
}
export const config = { path: "/api/ai-usage" };
