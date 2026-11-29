import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  overlayClear,
  overlayRead,
  overlaySet,
  patchItem,
  patchWithRollback,
} from "../optimistic-model.ts";

describe("optimistic overlay", () => {
  it("shows the pending value, then the server's once cleared", () => {
    const a = overlaySet(new Map<string, string>(), "r1", "done");
    assert.equal(overlayRead(a, "r1", "todo"), "done");
    assert.equal(overlayRead(a, "r2", "todo"), "todo");
    assert.equal(overlayRead(overlayClear(a, "r1", "done"), "r1", "todo"), "todo");
  });

  it("keeps a later write's entry when an earlier one settles", () => {
    const first = overlaySet(new Map<string, string>(), "r1", "doing");
    const second = overlaySet(first, "r1", "done");
    const settled = overlayClear(second, "r1", "doing");
    assert.equal(settled, second);
    assert.equal(overlayRead(settled, "r1", "todo"), "done");
  });

  it("never mutates the overlay it was given", () => {
    const empty = new Map<string, number>();
    overlaySet(empty, "x", 1);
    assert.equal(empty.size, 0);
  });
});

describe("optimistic cache patch", () => {
  type Row = { id: string; stage: string };
  const idOf = (r: Row) => r.id;
  const rows: Row[] = [
    { id: "a", stage: "new" },
    { id: "b", stage: "new" },
  ];

  it("patches one item and returns the same array when the id is absent", () => {
    const next = patchItem(rows, idOf, "b", (r) => ({ ...r, stage: "won" }));
    assert.deepEqual(next[1], { id: "b", stage: "won" });
    assert.equal(next[0], rows[0]);
    assert.equal(
      patchItem(rows, idOf, "zz", (r) => r),
      rows,
    );
  });

  it("rolls back only the patched item, keeping what the server refreshed meanwhile", () => {
    const { next, rollback } = patchWithRollback(rows, idOf, "a", (r) => ({ ...r, stage: "won" }));
    assert.equal(next[0]?.stage, "won");
    const refreshed = next.map((r) => (r.id === "b" ? { ...r, stage: "lost" } : r));
    assert.deepEqual(rollback(refreshed), [
      { id: "a", stage: "new" },
      { id: "b", stage: "lost" },
    ]);
  });
});
