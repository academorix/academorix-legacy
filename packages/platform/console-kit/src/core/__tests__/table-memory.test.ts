/*
 * A table's memory (ACA-1292): only well-formed fields survive, the key is the app's prefix plus
 * the table, storage that throws or holds junk reads as nothing, and a write keeps only what is
 * well formed. Also the missing-parts error of the list parts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { requireKitParts, type ConsoleKitParts } from "../../kit-parts";
import {
  DEFAULT_PAGE_SIZE,
  memoryKey,
  PAGE_SIZES,
  readMemory,
  sanitizeMemory,
  writeMemory,
} from "../table-memory";

describe("sanitizeMemory", () => {
  it("keeps a page size it offers and a list of column ids", () => {
    expect(sanitizeMemory({ pageSize: 50, hidden: ["a", "b"] })).toEqual({
      pageSize: 50,
      hidden: ["a", "b"],
    });
  });

  it("drops a page size it does not offer and a list that is not all strings", () => {
    expect(sanitizeMemory({ pageSize: 25, hidden: ["a", 3] })).toEqual({});
    expect(sanitizeMemory({ pageSize: "20" })).toEqual({});
  });

  it("reads anything that is not an object as nothing", () => {
    expect(sanitizeMemory(null)).toEqual({});
    expect(sanitizeMemory("x")).toEqual({});
    expect(sanitizeMemory(7)).toEqual({});
  });

  it("keeps at most 60 hidden columns", () => {
    const hidden = Array.from({ length: 80 }, (_, i) => `c${i}`);
    expect(sanitizeMemory({ hidden }).hidden).toHaveLength(60);
  });

  it("offers 20 per page unless told otherwise", () => {
    expect(PAGE_SIZES).toContain(DEFAULT_PAGE_SIZE);
    expect(DEFAULT_PAGE_SIZE).toBe(20);
  });
});

describe("memoryKey", () => {
  it("is the app's prefix and the table", () => {
    expect(memoryKey("academorix.oversight.table.", "academies")).toBe(
      "academorix.oversight.table.academies",
    );
  });
});

describe("readMemory and writeMemory", () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("writes only well-formed fields under the prefixed key and reads them back", () => {
    writeMemory("p.", "t", { pageSize: 100, hidden: ["x"] });
    expect(JSON.parse(store.get("p.t") ?? "null")).toEqual({ pageSize: 100, hidden: ["x"] });
    expect(readMemory("p.", "t")).toEqual({ pageSize: 100, hidden: ["x"] });
  });

  it("reads junk and broken JSON as nothing", () => {
    store.set("p.t", "{not json");
    expect(readMemory("p.", "t")).toEqual({});
    store.set("p.t", JSON.stringify({ pageSize: 3 }));
    expect(readMemory("p.", "t")).toEqual({});
  });

  it("reads and writes nothing when storage is blocked", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("blocked");
        },
      },
    });
    expect(readMemory("p.", "t")).toEqual({});
    expect(() => writeMemory("p.", "t", { pageSize: 10 })).not.toThrow();
  });
});

describe("requireKitParts", () => {
  it("hands back the app's parts", () => {
    const parts = {} as ConsoleKitParts;
    expect(requireKitParts(parts)).toBe(parts);
  });

  it("names the missing parts instead of drawing a list without them", () => {
    expect(() => requireKitParts(null)).toThrow(/parts/);
  });
});
