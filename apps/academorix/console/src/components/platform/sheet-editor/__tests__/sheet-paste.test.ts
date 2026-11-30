import assert from "node:assert/strict";
import { test } from "node:test";

import { rangeOf, valueAt } from "../sheet-model";
import { copyRange, parseClipboard, pasteBlock, toClipboard } from "../sheet-paste";
import { col, fresh } from "../sheet-test-kit";

test("Excel's block: tabs between cells, a line break after each row", () => {
  assert.deepEqual(parseClipboard("1\t2\r\n3\t4\r\n"), [
    ["1", "2"],
    ["3", "4"],
  ]);
  assert.deepEqual(parseClipboard("1\t2\n3\t4"), [
    ["1", "2"],
    ["3", "4"],
  ]);
  assert.deepEqual(parseClipboard(""), []);
});

test("quoted cells keep tabs, line breaks and quotes; blank cells and rows are kept", () => {
  assert.deepEqual(parseClipboard('"a\tb"\t"line\none"\t"say ""hi"""\r\n'), [
    ["a\tb", "line\none", 'say "hi"'],
  ]);
  assert.deepEqual(parseClipboard("a\t\tc\r\n\r\nd\r\n"), [["a", "", "c"], [""], ["d"]]);
});

test("copy and paste agree: what toClipboard writes parseClipboard reads", () => {
  const cells = [
    ["a\tb", "line\none", 'say "hi"'],
    ["", "x", "y"],
  ];
  assert.deepEqual(parseClipboard(toClipboard(cells)), cells);
});

test("a block lands at the anchor, cell by cell, as one undo step", () => {
  const out = pasteBlock(fresh(), "30\t12\r\n20\t6\r\n", { row: 0, col: col("price") });
  assert.equal(out.applied, 4);
  assert.equal(out.locked, 0);
  assert.equal(out.clipped, 0);
  assert.equal(valueAt(out.sheet, 0, col("price")), 3000);
  assert.equal(valueAt(out.sheet, 0, col("stock")), 12);
  assert.equal(valueAt(out.sheet, 1, col("price")), 2000);
  assert.equal(valueAt(out.sheet, 1, col("stock")), 6);
  assert.equal(out.sheet.undo.length, 1);
});

test("a block past the last row or column is clipped and counted", () => {
  // Rows: three. Starting at row 2 (the locked row) with three rows of two cells.
  const out = pasteBlock(fresh(), "1\t1\r\n2\t2\r\n3\t3", { row: 1, col: col("note") });
  // Row 1 and 2 exist; the third row is clipped (2 cells); note and iban exist but iban is masked.
  assert.equal(out.clipped, 2);
  assert.equal(out.locked, 3);
  assert.equal(out.applied, 1);
});

test("read only, masked and locked cells are skipped and counted", () => {
  const out = pasteBlock(fresh(), "x\t5\r\ny\t6\r\nz\t7", { row: 0, col: col("name") });
  // name is read only (3 skipped); row c is locked so its price is skipped too: 4 locked.
  assert.equal(out.locked, 4);
  assert.equal(out.applied, 2);
  assert.equal(valueAt(out.sheet, 0, col("price")), 500);
  assert.equal(valueAt(out.sheet, 2, col("price")), 900);
});

test("cells that do not read are kept as flagged text and still count as applied", () => {
  const out = pasteBlock(fresh(), "abc", { row: 0, col: col("price") });
  assert.equal(out.applied, 1);
  assert.equal(out.sheet.invalid.a?.price?.code, "money");
});

test("one copied cell pasted over a selection fills it", () => {
  const sel = rangeOf({ row: 0, col: col("stock") }, { row: 1, col: col("stock") });
  const out = pasteBlock(fresh(), "9", { row: 0, col: col("stock") }, sel);
  assert.equal(valueAt(out.sheet, 0, col("stock")), 9);
  assert.equal(valueAt(out.sheet, 1, col("stock")), 9);
});

test("an empty clipboard changes nothing", () => {
  const s = fresh();
  const out = pasteBlock(s, "", { row: 0, col: 0 });
  assert.equal(out.sheet, s);
  assert.equal(out.applied, 0);
});

test("copying a range gives the cells as the sheet shows them", () => {
  const s = fresh();
  const text = copyRange(s, { r0: 0, c0: col("price"), r1: 1, c1: col("size") });
  assert.equal(text, "25.00\t10\tSmall\r\n18.00\t4\tMedium");
  // A masked cell copies as shown, never unmasked.
  assert.equal(copyRange(s, { r0: 0, c0: col("iban"), r1: 0, c1: col("iban") }), "AE07 •••• 3456");
});
