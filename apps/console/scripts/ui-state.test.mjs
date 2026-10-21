#!/usr/bin/env node
/*
 * Spec 049 (tracker S.28): UI state model helpers.
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { mergeDismissed, readFlag, readList } from "../src/lib/ui-state-model.ts";

// --- mergeDismissed ---

test("mergeDismissed appends a new id", () => {
  assert.deepEqual(mergeDismissed(["a", "b"], "c"), ["a", "b", "c"]);
});

test("mergeDismissed deduplicates", () => {
  assert.deepEqual(mergeDismissed(["a", "b", "c"], "b"), ["a", "c", "b"]);
});

test("mergeDismissed caps at 20 by default", () => {
  const list = Array.from({ length: 20 }, (_, i) => `id-${i}`);
  const next = mergeDismissed(list, "new");
  assert.equal(next.length, 20);
  assert.equal(next[0], "id-1");
  assert.equal(next[19], "new");
});

test("mergeDismissed respects a custom cap", () => {
  const list = ["a", "b", "c", "d"];
  const next = mergeDismissed(list, "e", 3);
  assert.deepEqual(next, ["c", "d", "e"]);
});

test("mergeDismissed keeps the newest entries", () => {
  const list = ["old", "mid", "new"];
  const next = mergeDismissed(list, "newest", 3);
  assert.deepEqual(next, ["mid", "new", "newest"]);
});

// --- readFlag ---

test("readFlag returns false for a missing key", () => {
  assert.equal(readFlag([], "missing"), false);
});

test("readFlag returns false for a non-overridden entry", () => {
  assert.equal(
    readFlag([{ key: "test", value: true, overridden: false, effectiveValue: true }], "test"),
    false,
  );
});

test("readFlag returns false for a wrong type", () => {
  assert.equal(
    readFlag([{ key: "test", value: "yes", overridden: true, effectiveValue: "yes" }], "test"),
    false,
  );
});

test("readFlag returns the value for an overridden boolean", () => {
  assert.equal(
    readFlag([{ key: "test", value: true, overridden: true, effectiveValue: true }], "test"),
    true,
  );
  assert.equal(
    readFlag([{ key: "test", value: false, overridden: true, effectiveValue: false }], "test"),
    false,
  );
});

test("readFlag ignores unknown keys", () => {
  const entries = [
    { key: "other", value: true, overridden: true, effectiveValue: true },
    { key: "test", value: false, overridden: false, effectiveValue: false },
  ];
  assert.equal(readFlag(entries, "test"), false);
  assert.equal(readFlag(entries, "unknown"), false);
});

// --- readList ---

test("readList returns [] for a missing key", () => {
  assert.deepEqual(readList([], "missing"), []);
});

test("readList returns [] for a non-overridden entry", () => {
  assert.deepEqual(
    readList(
      [{ key: "test", value: ["a", "b"], overridden: false, effectiveValue: ["a", "b"] }],
      "test",
    ),
    [],
  );
});

test("readList returns [] for a wrong type (not an array)", () => {
  assert.deepEqual(
    readList(
      [{ key: "test", value: "not-array", overridden: true, effectiveValue: "not-array" }],
      "test",
    ),
    [],
  );
});

test("readList returns [] for a wrong type (mixed array)", () => {
  assert.deepEqual(
    readList(
      [{ key: "test", value: ["a", 1, null], overridden: true, effectiveValue: ["a", 1, null] }],
      "test",
    ),
    ["a"],
  );
});

test("readList returns the value for an overridden string array", () => {
  assert.deepEqual(
    readList(
      [{ key: "test", value: ["a", "b", "c"], overridden: true, effectiveValue: ["a", "b", "c"] }],
      "test",
    ),
    ["a", "b", "c"],
  );
});

test("readList ignores unknown keys", () => {
  const entries = [
    { key: "other", value: ["x", "y"], overridden: true, effectiveValue: ["x", "y"] },
    { key: "test", value: [], overridden: false, effectiveValue: [] },
  ];
  assert.deepEqual(readList(entries, "test"), []);
  assert.deepEqual(readList(entries, "unknown"), []);
});
