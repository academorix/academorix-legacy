#!/usr/bin/env node
/* Spec 051 D8: what a table remembers per person — sanitising, column order, views. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  deleteView,
  moveColumn,
  pageRange,
  pageWindow,
  reorderColumn,
  orderColumns,
  sanitizeMemory,
  saveView,
  sameState,
  viewFromState,
} from "../../src/components/dashboard/crud/table-memory.ts";

const cols = ["name", "team", "status", "dob"].map((id) => ({ id }));
const ids = (list) => list.map((c) => c.id);

test("only well-formed memory survives", () => {
  assert.deepEqual(sanitizeMemory(null), {});
  assert.deepEqual(
    sanitizeMemory({ pageSize: 25, hidden: ["a", 3], widths: { a: 120, b: 5, c: "x" } }),
    { widths: { a: 120 } },
  );
  assert.equal(sanitizeMemory({ pageSize: 50 }).pageSize, 50);
});

test("remembered order applies; unknown ids drop; new columns keep their place", () => {
  assert.deepEqual(ids(orderColumns(cols, ["status", "name", "gone"])), [
    "status",
    "name",
    "team",
    "dob",
  ]);
  assert.deepEqual(ids(orderColumns(cols, undefined)), ["name", "team", "status", "dob"]);
});

test("moving a column swaps it with its neighbour and stops at the edges", () => {
  assert.deepEqual(moveColumn(["a", "b", "c"], "b", -1), ["b", "a", "c"]);
  assert.deepEqual(moveColumn(["a", "b", "c"], "c", 1), ["a", "b", "c"]);
});

test("saving a view with an existing name replaces it, newest first", () => {
  const a = { id: "1", label: "Late payers", filters: {} };
  const b = { id: "2", label: "U12", filters: {} };
  const a2 = { id: "3", label: "late payers", filters: { status: "past_due" } };
  assert.deepEqual(
    saveView([a, b], a2).map((v) => v.id),
    ["3", "2"],
  );
});

test("page window: 1 2 3 4 … 20, and the same from the end", () => {
  assert.deepEqual(pageWindow(1, 20), [1, 2, 3, 4, "gap", 20]);
  assert.deepEqual(pageWindow(10, 20), [1, "gap", 9, 10, 11, "gap", 20]);
  assert.deepEqual(pageWindow(20, 20), [1, "gap", 17, 18, 19, 20]);
  assert.deepEqual(pageWindow(1, 3), [1, 2, 3]);
  assert.deepEqual(pageWindow(1, 1), [1]);
});

test("showing x–y of n", () => {
  assert.deepEqual(pageRange(2, 20, 238), { from: 21, to: 40 });
  assert.deepEqual(pageRange(12, 20, 238), { from: 221, to: 238 });
  assert.deepEqual(pageRange(1, 20, 0), { from: 0, to: 0 });
});

test("drag reorder and renames", () => {
  assert.deepEqual(reorderColumn(["a", "b", "c", "d"], "a", "c"), ["b", "c", "a", "d"]);
  assert.deepEqual(reorderColumn(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
  assert.deepEqual(reorderColumn(["a", "b"], "a", "zz"), ["a", "b"]);
  assert.deepEqual(sanitizeMemory({ names: { a: "  Nom ", b: "", c: 3 } }).names, { a: "Nom" });
});

test("sameState treats a missing filter as all", () => {
  const ALL = "all";
  const a = { filters: { status: "active" } };
  const b = { filters: { status: "active", team: ALL } };
  assert.equal(sameState(a, b, ALL), true);
  assert.equal(sameState({ filters: {} }, { filters: { x: ALL } }, ALL), true);
});

test("sameState ignores search case and hidden order", () => {
  const ALL = "all";
  assert.equal(
    sameState({ search: "ABC", hidden: ["a", "b"] }, { search: "abc", hidden: ["b", "a"] }, ALL),
    true,
  );
  assert.equal(sameState({ search: "X" }, { search: "Y" }, ALL), false);
});

test("viewFromState replaces a view with the same label ignoring case (with saveView)", () => {
  const state = { filters: { status: "past_due" } };
  const existing = [
    { id: "view:late payers", label: "Late payers", filters: {} },
    { id: "view:u12", label: "U12", filters: {} },
  ];
  const created = viewFromState("late payers", state);
  const merged = saveView(existing, created);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, "view:late payers");
  assert.deepEqual(merged[0].filters, state.filters);
});

test("deleteView removes only that id", () => {
  const views = [
    { id: "view:a", label: "A", filters: {} },
    { id: "view:b", label: "B", filters: {} },
  ];
  assert.deepEqual(
    deleteView(views, "view:a").map((v) => v.id),
    ["view:b"],
  );
  assert.equal(deleteView(views, "view:missing").length, 2);
});

test("mergeLayouts adds server-only tables", async () => {
  const { mergeLayouts } = await import("../../src/components/dashboard/crud/table-memory.ts");
  const local = { a: { pageSize: 20 } };
  const server = { b: { pageSize: 50 } };
  const merged = mergeLayouts(local, server);
  assert.equal(merged.b.pageSize, 50);
});

test("mergeLayouts keeps the local entry when both have one", async () => {
  const { mergeLayouts } = await import("../../src/components/dashboard/crud/table-memory.ts");
  const local = { a: { pageSize: 20 } };
  const server = { a: { pageSize: 50 } };
  const merged = mergeLayouts(local, server);
  assert.equal(merged.a.pageSize, 20);
});

test("mergeLayouts drops empty memories", async () => {
  const { mergeLayouts } = await import("../../src/components/dashboard/crud/table-memory.ts");
  const local = { a: { pageSize: 20 } };
  const server = { b: {}, c: { pageSize: 100 } };
  const merged = mergeLayouts(local, server);
  assert.equal("b" in merged, false);
  assert.equal(merged.c.pageSize, 100);
});

test("subscribeMemory fires after writeMemory and stops after unsubscribe", async () => {
  globalThis.window = {
    localStorage: { getItem: () => null, setItem: () => {}, length: 0, key: () => null },
  };
  const { subscribeMemory, writeMemory, setMemoryScope } =
    await import("../../src/components/dashboard/crud/table-memory.ts");
  setMemoryScope("u1", "t1");
  const events = [];
  const unsub = subscribeMemory((tableId) => events.push(tableId));
  writeMemory("test", { pageSize: 20 });
  assert.deepEqual(events, ["test"]);
  unsub();
  writeMemory("test2", { pageSize: 50 });
  assert.deepEqual(events, ["test"]);
  delete globalThis.window;
});

test("two users on one storage never see each other's memory", async () => {
  const data = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => data.set(k, v),
      get length() {
        return data.size;
      },
      key: (i) => [...data.keys()][i] ?? null,
    },
  };
  const m = await import("../../src/components/dashboard/crud/table-memory.ts");
  m.setMemoryScope("alice", "t1");
  m.writeMemory("athletes", { pageSize: 50 });
  m.setMemoryScope("bob", "t1");
  assert.deepEqual(m.readMemory("athletes"), {});
  assert.deepEqual(m.readAllMemory(), {});
  m.setMemoryScope("alice", "t2");
  assert.deepEqual(m.readAllMemory(), {});
  m.setMemoryScope("alice", "t1");
  assert.equal(m.readMemory("athletes").pageSize, 50);
  m.setMemoryScope(null, null);
  assert.deepEqual(m.readAllMemory(), {});
  delete globalThis.window;
});
