import { describe, expect, it } from "vitest";

import {
  OPEN_STORAGE_KEY,
  SETTINGS_OPEN_STORAGE_KEY,
  listing,
  loadOpen,
  openHolder,
  saveOpen,
  toggleOpen,
  type KeyValueStore,
} from "../rail-open-model";

const memory = (): KeyValueStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
};

describe("rail open groups", () => {
  it("starts closed with nothing remembered", () => {
    expect(loadOpen(memory()).size).toBe(0);
    expect(loadOpen(null).size).toBe(0);
  });

  it("opens the holder and leaves the rest", () => {
    const next = openHolder(new Set(["a"]), "b");
    expect([...next].sort()).toEqual(["a", "b"]);
    expect([...openHolder(new Set(), null)]).toEqual([]);
  });

  it("toggles one group without touching others", () => {
    const a = toggleOpen(new Set(["x"]), "y");
    expect([...a].sort()).toEqual(["x", "y"]);
    expect([...toggleOpen(a, "x")]).toEqual(["y"]);
  });

  it("remembers and restores", () => {
    const s = memory();
    saveOpen(s, new Set(["b", "a"]));
    expect([...loadOpen(s)]).toEqual(["a", "b"]);
  });

  it("keeps the settings list apart from the rail", () => {
    const s = memory();
    saveOpen(s, new Set(["people"]), SETTINGS_OPEN_STORAGE_KEY);
    expect(loadOpen(s).size).toBe(0);
    expect([...loadOpen(s, SETTINGS_OPEN_STORAGE_KEY)]).toEqual(["people"]);
  });

  it("keeps an app's own key apart from the console's (Venue remembers its own groups)", () => {
    const s = memory();
    saveOpen(s, new Set(["venues"]), "academorix.venue.rail.open");
    expect(loadOpen(s).size).toBe(0);
    expect([...loadOpen(s, "academorix.venue.rail.open")]).toEqual(["venues"]);
  });

  it("survives bad or refusing storage", () => {
    const s = memory();
    s.data.set(OPEN_STORAGE_KEY, "{oops");
    expect(loadOpen(s).size).toBe(0);
    s.data.set(OPEN_STORAGE_KEY, JSON.stringify([1, "a"]));
    expect([...loadOpen(s)]).toEqual(["a"]);
    const throwing: KeyValueStore = {
      getItem: () => {
        throw new Error("no");
      },
      setItem: () => {
        throw new Error("no");
      },
    };
    expect(loadOpen(throwing).size).toBe(0);
    expect(() => saveOpen(throwing, new Set(["a"]))).not.toThrow();
  });

  it("links to the index past twelve entries", () => {
    expect(listing(12)).toBe("list");
    expect(listing(13)).toBe("index");
  });
});
