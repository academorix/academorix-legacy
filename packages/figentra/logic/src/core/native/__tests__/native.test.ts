import { describe, expect, it } from "vitest";

import { createAsyncSafeStore } from "#core/model/safe-store";
import { asyncStorageBackend, secureStoreBackend } from "../index";

describe("native backends", () => {
  it("wrap AsyncStorage", async () => {
    const map = new Map<string, string>();
    const store = createAsyncSafeStore(
      asyncStorageBackend({
        getItem: async (k) => map.get(k) ?? null,
        setItem: async (k, v) => map.set(k, v),
        removeItem: async (k) => map.delete(k),
        getAllKeys: async () => [...map.keys()],
      }),
      { prefix: "m." },
    );
    expect(await store.set("k", [1])).toBe(true);
    expect(map.get("m.k")).toBe("[1]");
    expect(await store.get("k", { fallback: [] })).toEqual([1]);
    map.set("other", "keep");
    expect(await store.clear()).toBe(true);
    expect([...map.keys()]).toEqual(["other"]);
  });

  it("wrap SecureStore's differently named methods", async () => {
    const map = new Map<string, string>();
    const backend = secureStoreBackend({
      getItemAsync: async (k) => map.get(k) ?? null,
      setItemAsync: async (k, v) => map.set(k, v),
      deleteItemAsync: async (k) => map.delete(k),
    });
    await backend.setItem("t", "v");
    expect(await backend.getItem("t")).toBe("v");
    await backend.removeItem("t");
    expect(await backend.getItem("t")).toBeNull();
  });
});
