import { AsyncLocalStorage } from "node:async_hooks";

// Only the quota middleware creates an operation. Scope survives async child
// calls (including a background refresh) without trusting a client-supplied ID.
export const aiOperation = new AsyncLocalStorage();
