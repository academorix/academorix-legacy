#!/usr/bin/env node
/* Spec 051 D8: what a table remembers per person — sanitising, column order, views. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  moveColumn,
  orderColumns,
  sanitizeMemory,
  saveView,
} from "../src/components/dashboard/crud/table-memory.ts";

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
