import { afterEach, describe, expect, it, vi } from "vitest";

import { browserScopeStorage } from "../scope-storage";

function fakeWindow(store: Map<string, string>, blocked = false) {
  const guard = () => {
    if (blocked) throw new Error("blocked");
  };
  return {
    localStorage: {
      getItem: (k: string) => (guard(), store.get(k) ?? null),
      setItem: (k: string, v: string) => (guard(), void store.set(k, v)),
      removeItem: (k: string) => (guard(), void store.delete(k)),
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("browserScopeStorage", () => {
  it("keeps the scope under the key the privacy notice names", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", fakeWindow(store));
    await browserScopeStorage.set("scope.ten_1", "node_a");
    expect(store.get("academorix.scope.ten_1")).toBe("node_a");
    expect(await browserScopeStorage.get("scope.ten_1")).toBe("node_a");
    await browserScopeStorage.set("scope.ten_1", null);
    expect(store.has("academorix.scope.ten_1")).toBe(false);
  });

  it("reads nothing and ignores writes when storage is blocked", async () => {
    vi.stubGlobal("window", fakeWindow(new Map(), true));
    expect(await browserScopeStorage.get("scope.ten_1")).toBeNull();
    expect(() => browserScopeStorage.set("scope.ten_1", "x")).not.toThrow();
  });
});
