import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyRange,
  assertSheetSafe,
  canRedo,
  canUndo,
  clearRange,
  createSheet,
  fillDown,
  fillRight,
  isLocked,
  rangeOf,
  redo,
  setCell,
  textAt,
  undo,
  valueAt,
} from "../sheet-model";
import { col, COLUMNS, fresh, ROWS } from "../sheet-test-kit";
import { MAX_SHEET_ROWS, type SheetRow } from "../sheet-types";

test("rows past the limit are refused and counted", () => {
  const many: SheetRow[] = Array.from({ length: MAX_SHEET_ROWS + 7 }, (_, i) => ({
    id: String(i),
    values: {},
  }));
  const { sheet, refused } = createSheet(COLUMNS, many);
  assert.equal(sheet.rows.length, MAX_SHEET_ROWS);
  assert.equal(refused, 7);
  assert.equal(MAX_SHEET_ROWS, 200);
});

test("a special-category column cannot be in a sheet", () => {
  for (const id of ["medicalNotes", "medical", "safeguarding", "clearance", "injury", "allergies"])
    assert.throws(() => assertSheetSafe([{ id, kind: "text", label: id }]), /special-category/);
  assert.doesNotThrow(() => assertSheetSafe(COLUMNS));
});

test("a column id cannot repeat", () => {
  assert.throws(
    () =>
      assertSheetSafe([
        { id: "a", kind: "text", label: "A" },
        { id: "a", kind: "text", label: "A2" },
      ]),
    /twice/,
  );
});

test("a typed value becomes an edit; back at the original it is no edit", () => {
  let s = fresh();
  s = setCell(s, { row: 0, col: col("price") }, "30").sheet;
  assert.equal(valueAt(s, 0, col("price")), 3000);
  assert.equal(textAt(s, 0, col("price")), "30.00");
  assert.deepEqual(s.edits, { a: { price: 3000 } });
  s = setCell(s, { row: 0, col: col("price") }, "25").sheet;
  assert.deepEqual(s.edits, {});
});

test("text that does not read is kept as typed and flagged, and the value is unchanged", () => {
  let s = fresh();
  s = setCell(s, { row: 0, col: col("stock") }, "ten").sheet;
  assert.equal(textAt(s, 0, col("stock")), "ten");
  assert.equal(valueAt(s, 0, col("stock")), 10);
  assert.deepEqual(s.invalid.a?.stock, { text: "ten", code: "number" });
  s = setCell(s, { row: 0, col: col("stock") }, "11").sheet;
  assert.deepEqual(s.invalid, {});
  assert.equal(valueAt(s, 0, col("stock")), 11);
});

test("read only, masked and locked-row cells are never written", () => {
  const s = fresh();
  assert.equal(isLocked(s, 0, col("name")), true);
  assert.equal(isLocked(s, 0, col("iban")), true);
  assert.equal(isLocked(s, 2, col("price")), true);
  assert.equal(isLocked(s, 0, col("price")), false);
  const out = setCell(s, { row: 0, col: col("iban") }, "AE000000");
  assert.equal(out.locked, 1);
  assert.equal(out.applied, 0);
  assert.equal(out.sheet, s);
  assert.equal(setCell(s, { row: 2, col: col("price") }, "1").locked, 1);
});

test("a column can lock a cell from the server's answer per row", () => {
  const columns = [
    { id: "price", kind: "money" as const, label: "Price", locked: (r: SheetRow) => r.id === "b" },
  ];
  const { sheet } = createSheet(columns, ROWS);
  assert.equal(isLocked(sheet, 0, 0), false);
  assert.equal(isLocked(sheet, 1, 0), true);
});

test("a range takes one text; locked cells in it are counted, not written", () => {
  const s = fresh();
  const out = applyRange(
    s,
    rangeOf({ row: 0, col: col("price") }, { row: 2, col: col("price") }),
    "5",
  );
  assert.equal(out.applied, 2);
  assert.equal(out.locked, 1);
  assert.deepEqual(out.sheet.edits, { a: { price: 500 }, b: { price: 500 } });
});

test("clearing a range empties the cells", () => {
  const s = fresh();
  const out = clearRange(s, rangeOf({ row: 1, col: col("note") }, { row: 1, col: col("note") }));
  assert.equal(valueAt(out.sheet, 1, col("note")), null);
  assert.deepEqual(out.sheet.edits, { b: { note: null } });
});

test("fill down copies the top row's text through each column; fill right the left column", () => {
  const s = fresh();
  const down = fillDown(s, { r0: 0, c0: col("stock"), r1: 1, c1: col("size") });
  assert.equal(valueAt(down.sheet, 1, col("stock")), 10);
  assert.equal(valueAt(down.sheet, 1, col("size")), "s");
  const right = fillRight(s, { r0: 0, c0: col("stock"), r1: 1, c1: col("note") });
  assert.equal(valueAt(right.sheet, 1, col("note")), "4");
});

test("a whole range is one undo step; undo and redo restore it", () => {
  let s = fresh();
  s = applyRange(
    s,
    rangeOf({ row: 0, col: col("price") }, { row: 1, col: col("price") }),
    "5",
  ).sheet;
  assert.equal(s.undo.length, 1);
  assert.equal(canUndo(s), true);
  assert.equal(canRedo(s), false);
  const back = undo(s);
  assert.deepEqual(back.edits, {});
  assert.equal(canRedo(back), true);
  const again = redo(back);
  assert.deepEqual(again.edits, s.edits);
  assert.equal(canRedo(again), false);
});

test("a new edit clears redo; undo with nothing to undo changes nothing", () => {
  let s = fresh();
  assert.equal(undo(s), s);
  s = setCell(s, { row: 0, col: col("price") }, "1").sheet;
  s = undo(s);
  s = setCell(s, { row: 0, col: col("price") }, "2").sheet;
  assert.equal(canRedo(s), false);
});

test("setting a cell to what it already holds adds no undo step", () => {
  const s = fresh();
  const out = setCell(s, { row: 0, col: col("price") }, "25");
  assert.equal(out.sheet.undo.length, 0);
});
