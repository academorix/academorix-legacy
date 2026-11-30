import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { dropRetiredKeys } from "../storage-housekeeping.function";

/* The retired Focus toggle's per-page keys go on load; every other key stays. */
function fakeStorage(entries: Record<string, string>) {
  const m = new Map(Object.entries(entries));
  return {
    m,
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => void m.delete(k),
  };
}

describe("dropRetiredKeys", () => {
  it("removes only the academorix.console.focus:<page> keys", () => {
    const s = fakeStorage({
      "academorix.console.focus:/schedule": "1",
      "academorix.console.focus:/messages": "0",
      "academorix.console.filter-rail:/schedule": "open",
      "academorix.console.theme": "dark",
      "academorix.console.focus": "kept",
      "other.academorix.console.focus:/x": "kept",
    });
    dropRetiredKeys(s);
    assert.deepEqual([...s.m.keys()].sort(), [
      "academorix.console.filter-rail:/schedule",
      "academorix.console.focus",
      "academorix.console.theme",
      "other.academorix.console.focus:/x",
    ]);
  });

  it("survives a storage that throws", () => {
    const throwing = {
      get length(): number {
        throw new Error("SecurityError");
      },
      key: () => {
        throw new Error("SecurityError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    assert.doesNotThrow(() => dropRetiredKeys(throwing));
  });

  it("survives a key that cannot be removed", () => {
    const s = fakeStorage({ "academorix.console.focus:/trials": "1" });
    s.removeItem = () => {
      throw new Error("QuotaExceededError");
    };
    assert.doesNotThrow(() => dropRetiredKeys(s));
  });

  it("does nothing without a storage", () => {
    assert.doesNotThrow(() => dropRetiredKeys(null));
  });
});
