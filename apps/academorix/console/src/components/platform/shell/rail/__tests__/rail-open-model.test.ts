import assert from "node:assert/strict";
import { describe, it } from "node:test";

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
    assert.equal(loadOpen(memory()).size, 0);
    assert.equal(loadOpen(null).size, 0);
  });

  it("opens the holder and leaves the rest", () => {
    const next = openHolder(new Set(["a"]), "b");
    assert.deepEqual([...next].sort(), ["a", "b"]);
    assert.deepEqual([...openHolder(new Set(), null)], []);
  });

  it("toggles one group without touching others", () => {
    const a = toggleOpen(new Set(["x"]), "y");
    assert.deepEqual([...a].sort(), ["x", "y"]);
    assert.deepEqual([...toggleOpen(a, "x")], ["y"]);
  });

  it("remembers and restores", () => {
    const s = memory();
    saveOpen(s, new Set(["b", "a"]));
    assert.deepEqual([...loadOpen(s)], ["a", "b"]);
  });

  it("keeps the settings list apart from the rail", () => {
    const s = memory();
    saveOpen(s, new Set(["people"]), SETTINGS_OPEN_STORAGE_KEY);
    assert.equal(loadOpen(s).size, 0);
    assert.deepEqual([...loadOpen(s, SETTINGS_OPEN_STORAGE_KEY)], ["people"]);
  });

  it("survives bad or refusing storage", () => {
    const s = memory();
    s.data.set(OPEN_STORAGE_KEY, "{oops");
    assert.equal(loadOpen(s).size, 0);
    s.data.set(OPEN_STORAGE_KEY, JSON.stringify([1, "a"]));
    assert.deepEqual([...loadOpen(s)], ["a"]);
    const throwing: KeyValueStore = {
      getItem: () => {
        throw new Error("no");
      },
      setItem: () => {
        throw new Error("no");
      },
    };
    assert.equal(loadOpen(throwing).size, 0);
    assert.doesNotThrow(() => saveOpen(throwing, new Set(["a"])));
  });

  it("links to the index past twelve entries", () => {
    assert.equal(listing(12), "list");
    assert.equal(listing(13), "index");
  });
});
