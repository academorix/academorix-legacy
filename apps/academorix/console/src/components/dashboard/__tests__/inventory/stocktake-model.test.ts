/**
 * The stocktake sheet's rules (ACA-776): typed counts, unsaved lines, save batches, totals and the
 * totals row, the keys a count box keeps (ui.md 5g.7 data-entry tables), order, search and the open
 * stocktake per branch.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ShopStocktake, ShopStocktakeLine } from "@academorix/api";

import {
  entryKey,
  filterLines,
  lineKey,
  openAt,
  parseCount,
  pendingCounts,
  saveBatches,
  sheetSummary,
  sheetTotals,
  shownVariance,
  sortLines,
  stocktakeLifecycle,
} from "../../inventory/stocktake-model";

const line = (name: string, o: Partial<ShopStocktakeLine> = {}): ShopStocktakeLine => ({
  productId: `prd_${name}`,
  productName: name,
  variant: null,
  expected: 10,
  counted: null,
  variance: null,
  postedDelta: null,
  countedAt: null,
  ...o,
});

const take = (o: Partial<ShopStocktake> = {}): ShopStocktake => ({
  id: "sst_1",
  scopeId: "scp_a",
  scopeName: "North",
  status: "open",
  note: null,
  lineCount: 2,
  countedCount: 0,
  varianceUnits: 0,
  openedByUserId: null,
  openedAt: "2026-11-28T08:00:00Z",
  closedByUserId: null,
  closedAt: null,
  version: 1,
  ...o,
});

describe("parseCount", () => {
  it("reads blank as clear, whole numbers as counts, and refuses the rest", () => {
    assert.deepEqual(parseCount("  "), { kind: "empty" });
    assert.deepEqual(parseCount("0"), { kind: "count", value: 0 });
    assert.deepEqual(parseCount(" 42 "), { kind: "count", value: 42 });
    assert.deepEqual(parseCount("-1"), { kind: "invalid" });
    assert.deepEqual(parseCount("2.5"), { kind: "invalid" });
    assert.deepEqual(parseCount("abc"), { kind: "invalid" });
    assert.deepEqual(parseCount("100001"), { kind: "invalid" });
  });
});

describe("pendingCounts", () => {
  const shirt = line("Shirt", { variant: "M", counted: 4 });
  const socks = line("Socks");
  it("sends only lines whose typed count differs from the saved one", () => {
    const r = pendingCounts([shirt, socks], {
      [lineKey(shirt)]: "4",
      [lineKey(socks)]: "7",
    });
    assert.deepEqual(r.counts, [{ productId: socks.productId, variant: null, counted: 7 }]);
    assert.deepEqual(r.invalid, []);
  });
  it("clears a saved count when the box is emptied and flags text that is not a count", () => {
    const r = pendingCounts([shirt, socks], { [lineKey(shirt)]: "", [lineKey(socks)]: "x" });
    assert.deepEqual(r.counts, [{ productId: shirt.productId, variant: "M", counted: null }]);
    assert.deepEqual(r.invalid, [lineKey(socks)]);
  });
});

describe("saveBatches", () => {
  it("splits counts to the server's per-save limit", () => {
    assert.deepEqual(
      saveBatches([1, 2, 3, 4, 5], 2).map((b) => b.length),
      [2, 2, 1],
    );
    assert.deepEqual(saveBatches([], 2), []);
  });
});

describe("sheetSummary", () => {
  it("totals counted lines and the items short or over, typed counts included", () => {
    const a = line("A", { counted: 8 });
    const b = line("B");
    const c = line("C", { counted: 10 });
    const s = sheetSummary([a, b, c], { [lineKey(b)]: "13" });
    assert.deepEqual(s, { lines: 3, counted: 3, uncounted: 0, short: 2, over: 3 });
    assert.equal(shownVariance(a, {}), -2);
    assert.equal(shownVariance(b, {}), null);
  });
});

describe("sheetTotals", () => {
  it("adds up the shelf, the counts and the net difference, typed counts included", () => {
    const a = line("A", { counted: 8 });
    const b = line("B");
    const c = line("C", { expected: 4 });
    assert.deepEqual(sheetTotals([a, b, c], { [lineKey(b)]: "13" }), {
      lines: 3,
      expected: 24,
      counted: 21,
      difference: 1,
    });
  });

  it("is blank, not zero, while nothing is counted, and reads the posted change once posted", () => {
    assert.deepEqual(sheetTotals([line("A"), line("B")]), {
      lines: 2,
      expected: 20,
      counted: null,
      difference: null,
    });
    const posted = [
      line("A", { counted: 7, postedDelta: -3 }),
      line("B", { counted: 10, postedDelta: 0 }),
      line("C"),
    ];
    assert.deepEqual(sheetTotals(posted, {}, true), {
      lines: 3,
      expected: 30,
      counted: 17,
      difference: -3,
    });
    // A typed count that is not a number keeps the saved one in the total.
    assert.equal(
      sheetTotals([line("A", { counted: 5 })], { [lineKey(line("A"))]: "x" }).counted,
      5,
    );
    assert.deepEqual(sheetTotals([]), { lines: 0, expected: 0, counted: null, difference: null });
  });
});

describe("entryKey", () => {
  const press = (key: string, o: Partial<Parameters<typeof entryKey>[0]> = {}) => ({
    key,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    ...o,
  });

  it("moves down the column on Enter and arrow-down, up on Shift+Enter and arrow-up", () => {
    assert.deepEqual(entryKey(press("Enter"), 0, 3), { kind: "move", to: 1 });
    assert.deepEqual(entryKey(press("ArrowDown"), 1, 3), { kind: "move", to: 2 });
    assert.deepEqual(entryKey(press("ArrowUp"), 2, 3), { kind: "move", to: 1 });
    assert.deepEqual(entryKey(press("Enter", { shiftKey: true }), 1, 3), { kind: "move", to: 0 });
  });

  it("stays at the ends of the column, never leaving the sheet", () => {
    assert.deepEqual(entryKey(press("Enter"), 2, 3), { kind: "stay" });
    assert.deepEqual(entryKey(press("ArrowDown"), 2, 3), { kind: "stay" });
    assert.deepEqual(entryKey(press("ArrowUp"), 0, 3), { kind: "stay" });
    assert.deepEqual(entryKey(press("Enter", { shiftKey: true }), 0, 1), { kind: "stay" });
  });

  it("keeps typing, the caret keys and Tab in the box, away from the grid", () => {
    for (const key of [
      "4",
      "a",
      " ",
      "ArrowLeft",
      "ArrowRight",
      "Home",
      "End",
      "Tab",
      "Backspace",
      "Delete",
    ])
      assert.deepEqual({ key, a: entryKey(press(key), 1, 3) }, { key, a: { kind: "box" } });
    // Word and line jumps inside the box (Ctrl / Cmd / Alt with an arrow) stay in the box too.
    assert.deepEqual(entryKey(press("ArrowLeft", { ctrlKey: true }), 1, 3), { kind: "box" });
    assert.deepEqual(entryKey(press("ArrowDown", { altKey: true }), 1, 3), { kind: "box" });
    assert.deepEqual(entryKey(press("ArrowUp", { shiftKey: true }), 1, 3), { kind: "box" });
  });

  it("lets shortcuts and Escape through", () => {
    assert.deepEqual(entryKey(press("Enter", { metaKey: true }), 1, 3), { kind: "pass" });
    assert.deepEqual(entryKey(press("k", { metaKey: true }), 1, 3), { kind: "pass" });
    assert.deepEqual(entryKey(press("s", { ctrlKey: true }), 1, 3), { kind: "pass" });
    assert.deepEqual(entryKey(press("Escape"), 1, 3), { kind: "pass" });
  });

  it("ignores a box that is not on the sheet", () => {
    assert.deepEqual(entryKey(press("Enter"), Number.NaN, 3), { kind: "pass" });
    assert.deepEqual(entryKey(press("Enter"), 3, 3), { kind: "pass" });
    assert.deepEqual(entryKey(press("Enter"), -1, 3), { kind: "pass" });
  });
});

describe("sortLines and filterLines", () => {
  it("orders by product then size, and finds by name or size", () => {
    const lines = [line("Shirt", { variant: "10" }), line("Ball"), line("Shirt", { variant: "8" })];
    assert.deepEqual(
      sortLines(lines).map((l) => `${l.productName}${l.variant ?? ""}`),
      ["Ball", "Shirt8", "Shirt10"],
    );
    assert.equal(filterLines(lines, "shi").length, 2);
    assert.equal(filterLines(lines, "10").length, 1);
    assert.equal(filterLines(lines, " ").length, 3);
  });
});

describe("status", () => {
  it("maps each status to a chip and finds the open stocktake at a branch", () => {
    assert.equal(stocktakeLifecycle("open"), "processing");
    assert.equal(stocktakeLifecycle("posted"), "active");
    assert.equal(stocktakeLifecycle("cancelled"), "inactive");
    const list = [take({ status: "posted" }), take({ id: "sst_2" })];
    assert.equal(openAt(list, "scp_a")?.id, "sst_2");
    assert.equal(openAt(list, "scp_b"), null);
    assert.equal(openAt(list, null), null);
  });
});
