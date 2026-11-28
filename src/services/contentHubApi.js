/**
 * Content Hub Q&A — per-item trial API client.
 * Only call these when canUseTrialFeatures() is true (trial / walkthrough logins).
 */
import API from "./api.js";

const TIMEOUT_MS = 20_000;

/** Waits between attempts for network errors and 5xx (the backend can take a few seconds to come back after a restart). */
const READ_RETRY_DELAYS_MS = [1000, 2500, 5000];

/**
 * Full library (throws on failure so callers never mistake an error for an empty library).
 * Retries network errors and 5xx a few times; 4xx errors are final.
 */
export async function fetchQaLibraryFromServer() {
  const url = "/trial/features/contentHub";
  let res;
  for (let attempt = 0; ; attempt += 1) {
    try {
      res = await API.get(url, { timeout: TIMEOUT_MS });
      break;
    } catch (err) {
      const status = err?.response?.status;
      const retryable = !status || status >= 500;
      if (!retryable || attempt >= READ_RETRY_DELAYS_MS.length) throw err;
      await new Promise((resolve) => setTimeout(resolve, READ_RETRY_DELAYS_MS[attempt]));
    }
  }
  const list = res?.data?.data?.qaLibrary;
  return Array.isArray(list) ? list : [];
}

export async function pushQaItemsToServer(items) {
  const list = Array.isArray(items) ? items : [items];
  if (list.length === 0) return null;
  if (list.length === 1) {
    const res = await API.post("/trial/content-hub/qas", list[0], { timeout: TIMEOUT_MS });
    return res.data;
  }
  const res = await API.post("/trial/content-hub/qas/bulk", { items: list }, { timeout: TIMEOUT_MS });
  return res.data;
}

export async function patchQaItemOnServer(id, updates) {
  const res = await API.patch(
    `/trial/content-hub/qas/${encodeURIComponent(id)}`,
    updates,
    { timeout: TIMEOUT_MS },
  );
  return res.data;
}

export async function deleteQaItemOnServer(id) {
  const res = await API.delete(`/trial/content-hub/qas/${encodeURIComponent(id)}`, {
    timeout: TIMEOUT_MS,
  });
  return res.data;
}

export async function deleteQaItemsForSourceOnServer(sourceDocumentId) {
  const res = await API.delete("/trial/content-hub/qas", {
    params: { sourceDocumentId },
    timeout: TIMEOUT_MS,
  });
  return res.data;
}
