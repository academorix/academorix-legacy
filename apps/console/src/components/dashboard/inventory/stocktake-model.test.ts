/**
 * The stocktake sheet's rules (ACA-776): typed counts, unsaved lines, save batches, totals, order,
 * search and the open stocktake per branch.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ShopStocktake, ShopStocktakeLine } from "@academorix/api";

import {
  filterLines,
  lineKey,
  openAt,
  parseCount,
  pendingCounts,
  saveBatches,
  sheetSummary,
  shownVariance,
  sortLines,
  stocktakeLifecycle,
} from "./stocktake-model";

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
