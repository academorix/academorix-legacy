import assert from "node:assert/strict";
import { test } from "node:test";

import { buildBatch, canReview, cellProblem, changedCells, problemCells } from "../sheet-batch";
import { applyRange, createSheet, rangeOf, setCell } from "../sheet-model";
import { col, fresh, ROWS } from "../sheet-test-kit";

test("nothing changed: no review, an empty batch", () => {
  const s = fresh();
  assert.equal(canReview(s), false);
  assert.deepEqual(buildBatch(s), { rows: [], cells: 0 });
  assert.deepEqual(changedCells(s), []);
});

test("the batch carries only the changed cells, per row, with the row's version", () => {
  let s = fresh();
  s = setCell(s, { row: 0, col: col("price") }, "30").sheet;
  s = setCell(s, { row: 1, col: col("stock") }, "5").sheet;
  s = setCell(s, { row: 1, col: col("price") }, "18").sheet; // back to its original: not in the batch
  const batch = buildBatch(s);
  assert.deepEqual(batch, {
    rows: [
      { id: "a", version: 1, patch: { price: 3000 } },
      { id: "b", version: 4, patch: { stock: 5 } },
    ],
    cells: 2,
  });
  assert.equal(canReview(s), true);
});

test("money is integer minor units and a switch a boolean in the patch", () => {
  let s = fresh();
  s = setCell(s, { row: 0, col: col("price") }, "12.34").sheet;
  s = setCell(s, { row: 0, col: col("active") }, "no").sheet;
  const patch = buildBatch(s).rows[0]!.patch;
  assert.equal(patch.price, 1234);
  assert.equal(Number.isInteger(patch.price), true);
  assert.equal(patch.active, false);
});

test("the review list shows before and after as the cells show them", () => {
  let s = fresh();
  s = setCell(s, { row: 0, col: col("size") }, "medium").sheet;
  const [c] = changedCells(s);
  assert.deepEqual(c, {
    rowId: "a",
    colId: "size",
    before: "s",
    after: "m",
    beforeText: "Small",
    afterText: "Medium",
  });
});

test("a cell that did not read blocks the review", () => {
  let s = fresh();
  s = setCell(s, { row: 0, col: col("price") }, "30").sheet;
  s = setCell(s, { row: 1, col: col("since") }, "tomorrow").sheet;
  assert.deepEqual(cellProblem(s, 1, col("since")), { code: "date" });
  assert.equal(canReview(s), false);
  assert.equal(problemCells(s).length, 1);
});

test("a required cell left empty is a problem, and a column rule's message is kept", () => {
  let s = fresh();
  s = setCell(s, { row: 0, col: col("price") }, "").sheet;
  assert.deepEqual(cellProblem(s, 0, col("price")), { code: "required" });
  const columns = [
    {
      id: "price",
      kind: "money" as const,
      label: "Price",
      validate: (v: unknown) => (typeof v === "number" && v > 10000 ? "Too high" : null),
    },
  ];
  let t = createSheet(columns, ROWS).sheet;
  t = setCell(t, { row: 0, col: 0 }, "500").sheet;
  assert.deepEqual(cellProblem(t, 0, 0), { code: "custom", message: "Too high" });
  assert.equal(canReview(t), false);
});

test("read only and masked cells never have problems or edits", () => {
  const s = fresh();
  assert.equal(cellProblem(s, 0, col("iban")), null);
  assert.equal(cellProblem(s, 0, col("name")), null);
});

test("a locked row is never in the batch", () => {
  const s = applyRange(
    fresh(),
    rangeOf({ row: 0, col: col("stock") }, { row: 2, col: col("stock") }),
    "7",
  ).sheet;
  assert.deepEqual(
    buildBatch(s).rows.map((r) => r.id),
    ["a", "b"],
  );
});
