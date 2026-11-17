import { describe, expect, it } from "vitest";

import {
  createAsyncSafeStore,
  createSafeStore,
  memoryBackend,
  type AsyncBackend,
  type SyncBackend,
} from "./safe-store";

const throwing: SyncBackend = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("full");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

const isNumberList = (v: unknown): v is number[] =>
  Array.isArray(v) && v.every((n) => typeof n === "number");

describe("createSafeStore", () => {
  it("stores and reads JSON under a prefix", () => {
    const backend = memoryBackend();
    const store = createSafeStore(backend, { prefix: "academorix.console." });
    expect(store.set("columns", ["a", "b"])).toBe(true);
    expect(backend.getItem("academorix.console.columns")).toBe('["a","b"]');
    expect(store.get("columns", { fallback: [] as string[] })).toEqual(["a", "b"]);
  });

  it("answers the fallback when nothing is stored", () => {
    const store = createSafeStore(memoryBackend());
    expect(store.get("missing", { fallback: 7 })).toBe(7);
    expect(store.getString("missing")).toBeNull();
  });

  it("answers the fallback when the stored text is not JSON", () => {
    const store = createSafeStore(memoryBackend({ k: "{broken" }));
    expect(store.get("k", { fallback: "x" })).toBe("x");
    expect(store.getString("k")).toBe("{broken");
  });

  it("uses a stored value only when the validator accepts it", () => {
    const store = createSafeStore(memoryBackend({ ok: "[1,2]", old: '["a"]' }));
    expect(store.get("ok", { fallback: [], validate: isNumberList })).toEqual([1, 2]);
    expect(store.get("old", { fallback: [0], validate: isNumberList })).toEqual([0]);
  });

  it("keeps a stored null when the validator allows it", () => {
    const store = createSafeStore(memoryBackend({ k: "null" }));
    expect(store.get<null | string>("k", { fallback: "x" })).toBeNull();
  });

  it("never throws when storage does", () => {
    const store = createSafeStore(throwing);
    expect(store.get("k", { fallback: 1 })).toBe(1);
    expect(store.getString("k")).toBeNull();
    expect(store.set("k", 1)).toBe(false);
    expect(store.setString("k", "v")).toBe(false);
    expect(store.remove("k")).toBe(false);
  });

  it("refuses a value that has no JSON form instead of storing undefined", () => {
    const backend = memoryBackend();
    const store = createSafeStore(backend);
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(store.set("a", undefined)).toBe(false);
    expect(store.set("b", () => 1)).toBe(false);
    expect(store.set("c", cycle)).toBe(false);
    expect(store.set("d", 10n)).toBe(false);
    expect(backend.getItem("a")).toBeNull();
  });

  it("removes a key", () => {
    const store = createSafeStore(memoryBackend({ k: "1" }));
    expect(store.remove("k")).toBe(true);
    expect(store.get("k", { fallback: 0 })).toBe(0);
  });

  it("clears only its own prefix, and only when it has one and the backend can list", () => {
    const backend = memoryBackend({ "a.x": "1", "a.y": "2", "b.x": "3" });
    expect(createSafeStore(backend, { prefix: "a." }).clear()).toBe(true);
    expect(backend.keys!()).toEqual(["b.x"]);
    expect(createSafeStore(backend).clear()).toBe(false);
    expect(backend.keys!()).toEqual(["b.x"]);
    const blind: SyncBackend = { ...backend, keys: undefined };
    expect(createSafeStore(blind, { prefix: "b." }).clear()).toBe(false);
    expect(createSafeStore(throwing, { prefix: "b." }).clear()).toBe(false);
  });

  it("keeps two prefixes apart", () => {
    const backend = memoryBackend();
    const a = createSafeStore(backend, { prefix: "a." });
    const b = createSafeStore(backend, { prefix: "b." });
    a.set("k", 1);
    expect(b.get("k", { fallback: 0 })).toBe(0);
  });
});

describe("createAsyncSafeStore", () => {
  const asyncMemory = (): AsyncBackend & { map: Map<string, string> } => {
    const map = new Map<string, string>();
    return {
      map,
      getItem: async (k) => map.get(k) ?? null,
      setItem: async (k, v) => void map.set(k, v),
      removeItem: async (k) => void map.delete(k),
    };
  };
  const failing: AsyncBackend = {
    getItem: () => Promise.reject(new Error("no module")),
    setItem: () => Promise.reject(new Error("no module")),
    removeItem: () => Promise.reject(new Error("no module")),
  };

  it("stores and reads JSON under a prefix", async () => {
    const backend = asyncMemory();
    const store = createAsyncSafeStore(backend, { prefix: "app." });
    expect(await store.set("n", { a: 1 })).toBe(true);
    expect(backend.map.get("app.n")).toBe('{"a":1}');
    expect(await store.get("n", { fallback: {} })).toEqual({ a: 1 });
    expect(await store.remove("n")).toBe(true);
    expect(await store.get("n", { fallback: 0 })).toBe(0);
  });

  it("answers fallbacks when the backend rejects", async () => {
    const store = createAsyncSafeStore(failing);
    expect(await store.get("k", { fallback: 3 })).toBe(3);
    expect(await store.getString("k")).toBeNull();
    expect(await store.set("k", 1)).toBe(false);
    expect(await store.setString("k", "v")).toBe(false);
    expect(await store.remove("k")).toBe(false);
  });

  it("clears its prefix when the backend can list its keys", async () => {
    const backend = { ...asyncMemory() };
    const withKeys: AsyncBackend = { ...backend, keys: async () => [...backend.map.keys()] };
    const store = createAsyncSafeStore(withKeys, { prefix: "app." });
    await store.set("a", 1);
    backend.map.set("other.k", "x");
    expect(await store.clear()).toBe(true);
    expect([...backend.map.keys()]).toEqual(["other.k"]);
    expect(await createAsyncSafeStore(backend, { prefix: "app." }).clear()).toBe(false);
    expect(await createAsyncSafeStore(failing, { prefix: "app." }).clear()).toBe(false);
  });

  it("checks the stored value with the validator", async () => {
    const store = createAsyncSafeStore(asyncMemory());
    await store.setString("k", '"text"');
    expect(await store.get("k", { fallback: [0], validate: isNumberList })).toEqual([0]);
  });
});
