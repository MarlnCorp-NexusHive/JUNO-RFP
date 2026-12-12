import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

// Synchronous read/modify/rename transactions: one backend process on a durable volume.
// Never silently replace a corrupt or unreadable ledger with an empty one.
function ledgerPath() {
  const trial = process.env.TRIAL_DATA_PATH || process.env.JUNO_TRIAL_DATA_PATH;
  const dir = trial ? path.dirname(trial) : process.env.TRIAL_DATA_DIR || fileURLToPath(new URL("./data", import.meta.url));
  return process.env.JUNO_SUBSCRIPTION_LEDGER_PATH || path.join(dir, "subscription-ledger.json");
}
function read() {
  let text;
  try { text = fs.readFileSync(ledgerPath(), "utf8"); }
  catch (err) {
    if (err.code === "ENOENT") return { version: 1, stripe: {}, custom: {} };
    throw err;
  }
  const db = JSON.parse(text);
  if (db?.version !== 1 || ![db.stripe, db.custom].every(x => x && typeof x === "object" && !Array.isArray(x))) throw new Error("Invalid subscription ledger");
  return db;
}
function save(db) {
  const file = ledgerPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(db), { flag: "wx", mode: 0o600, flush: true });
    fs.renameSync(temp, file);
  } finally { fs.rmSync(temp, { force: true }); }
}
export const validSubId = id => typeof id === "string" && /^sub_[A-Za-z0-9]+$/.test(id);
export const validTenantId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && !(id in Object.prototype);
export function checkoutAttempt(tenantId, replacement) {
  if (!validTenantId(tenantId)) throw new Error("Invalid checkout tenant");
  const db = read();
  if (db.checkouts !== undefined && (!db.checkouts || typeof db.checkouts !== "object" || Array.isArray(db.checkouts)))
    throw new Error("Invalid checkout ledger");
  if (replacement !== undefined) {
    db.checkouts ??= {};
    if (replacement === null) delete db.checkouts[tenantId];
    else db.checkouts[tenantId] = replacement;
    save(db);
  }
  return db.checkouts?.[tenantId] || null;
}
const rank = { team: 1, professional: 2, enterprise_pro: 3, custom: 4 };

// Price IDs, never a checkout label or metadata.plan, determine Stripe entitlements.
function planForPrice(id, env) {
  const matches = [];
  for (const [plan, prefix] of [["team", "TEAM"], ["professional", "PRO"], ["enterprise_pro", "ENT"]]) {
    for (const period of ["MONTHLY", "ANNUAL"]) {
      if (typeof id === "string" && /^price_[a-zA-Z0-9]+$/.test(id) && env[`STRIPE_PRICE_${prefix}_${period}`] === id) matches.push(plan);
    }
  }
  return matches.length === 1 ? matches[0] : null;
}
export function stripeSnapshot(sub, env = process.env) {
  const items = sub.items?.data;
  const item = !sub.items?.has_more && Array.isArray(items) && items.length === 1 ? items[0] : null;
  const plan = planForPrice(item?.price?.id, env);
  const end = item?.current_period_end ?? sub.current_period_end;
  const expiresAt = Number.isSafeInteger(end) && end > 0 && end <= 8.64e12 ? new Date(end * 1000).toISOString() : null;
  return {
    source: "stripe", plan, status: plan && sub.status === "active" && !sub.pause_collection &&
      sub.latest_invoice?.status === "paid" && Date.parse(expiresAt) > Date.now() ? "active" : "inactive",
    expiresAt,
    features: [], limits: {},
  };
}
export function getStripeTenant(id) {
  return validSubId(id) ? read().stripe[id]?.tenantId || null : null;
}
export function saveStripeSubscription(id, tenantId, snapshot) {
  if (!validSubId(id) || !validTenantId(tenantId)) throw new Error("Invalid subscription binding");
  const db = read();
  const existing = db.stripe[id];
  if (existing && existing.tenantId !== tenantId) throw new Error("Subscription already bound");
  const row = { ...snapshot, tenantId, subscriptionId: id };
  if (JSON.stringify(existing) !== JSON.stringify(row)) {
    db.stripe[id] = row;
    save(db);
  }
}
export function saveCustomSubscription(tenantId, grant) {
  if (!validTenantId(tenantId)) throw new Error("Invalid tenant");
  const db = read();
  db.custom[tenantId] = { ...grant, source: "custom", plan: "custom", tenantId };
  save(db);
}
export function getSubscription(tenantId) {
  if (!validTenantId(tenantId)) return null;
  const db = read();
  const records = [db.custom[tenantId], ...Object.values(db.stripe).filter(r => r.tenantId === tenantId)].filter(Boolean);
  const active = records.filter(r => r.status === "active" &&
    ((r.source === "custom" && r.expiresAt == null) || Date.parse(r.expiresAt) > Date.now()));
  return active.sort((a, b) => rank[b.plan] - rank[a.plan])[0] || (records[0] ? { ...records[0], status: "inactive" } : null);
}
