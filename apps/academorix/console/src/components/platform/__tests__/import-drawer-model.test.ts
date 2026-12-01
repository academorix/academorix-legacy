import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canGoBack,
  canLeaveValidate,
  needsLook,
  orderRows,
  primaryLabelKey,
  uploadProblem,
  withColumn,
  type ImportCheck,
  type ImportRowReport,
} from "../import-drawer-model";

const row = (line: number, errors = 0, warnings = 0): ImportRowReport => ({
  line,
  label: `Row ${line}`,
  errors: Array.from({ length: errors }, () => ({ message: "bad" })),
  warnings: Array.from({ length: warnings }, () => "careful"),
});
const report = (over: Partial<ImportCheck> = {}): ImportCheck => ({
  total: 3,
  valid: 2,
  invalid: 1,
  fileErrors: [],
  ignoredColumns: [],
  rows: [],
  ...over,
});

test("the main button says Next, then Import, then Finish", () => {
  assert.equal(primaryLabelKey(0), "console.import.next");
  assert.equal(primaryLabelKey(2), "console.import.next");
  assert.equal(primaryLabelKey(3), "console.import.start");
  assert.equal(primaryLabelKey(4), "console.import.finish");
});

test("back works from Map to Confirm only", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(canGoBack), [false, true, true, true, false]);
});

test("Validate waits for a checked file with a ready row", () => {
  assert.equal(canLeaveValidate(null), false);
  assert.equal(canLeaveValidate(report()), true);
  assert.equal(canLeaveValidate(report({ valid: 0 })), false);
  assert.equal(canLeaveValidate(report({ fileErrors: ["no header"] })), false);
});

test("an all-or-nothing import waits for a clean file", () => {
  assert.equal(canLeaveValidate(report(), true), false);
  assert.equal(canLeaveValidate(report({ invalid: 0 }), true), true);
});

test("Upload problems: no text, no data row, too many rows", () => {
  assert.equal(uploadProblem("  ", [], 10), "needCsv");
  assert.equal(uploadProblem("a,b", [["a", "b"]], 10), "noRows");
  assert.equal(uploadProblem("a", [["a"], ["1"], ["2"], ["3"]], 2), "tooMany");
  assert.equal(uploadProblem("a", [["a"], ["1"]], 2), null);
});

test("rows to look at come first: errors, then warnings, then the ready ones by line", () => {
  const { all, problems } = orderRows([row(2), row(3, 0, 1), row(4, 1), row(5, 2), row(6)]);
  assert.deepEqual(
    all.map((r) => r.line),
    [4, 5, 3, 2, 6],
  );
  assert.deepEqual(
    problems.map((r) => r.line),
    [4, 5, 3],
  );
  assert.equal(needsLook(row(9)), false);
});

test("withColumn sets a header index or clears the field", () => {
  assert.deepEqual(withColumn({ a: 0 }, "b", "2"), { a: 0, b: 2 });
  assert.deepEqual(withColumn({ a: 0 }, "a", ""), { a: -1 });
});
