import { accountScope } from "./entitlements.js";

/**
 * Namespace localStorage keys by tenant when a trial session is active.
 * Demo (no trial session) keeps original keys so existing demos are untouched.
 */
export function scopedStorageKey(baseKey) {
  const scope = accountScope();
  return scope ? `juno_account_${encodeURIComponent(scope)}__${baseKey}` : baseKey;
}

export function isScopedStorageEventKey(eventKey, baseKey) {
  return eventKey === scopedStorageKey(baseKey);
}
