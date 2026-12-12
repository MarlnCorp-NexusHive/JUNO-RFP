import { describe, expect, it } from "vitest";
import { spokenNameFromSession } from "./sageAssistantApi.js";

describe("Sage Assistant name", () => {
  it("uses the first name from the signed-in profile", () => {
    const store = new Map();
    globalThis.localStorage = {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
    };
    localStorage.setItem("rbac_current_user", JSON.stringify({ displayName: "Maya Reed", email: "maya@brightfutures.org" }));
    expect(spokenNameFromSession()).toBe("Maya");
  });
});
