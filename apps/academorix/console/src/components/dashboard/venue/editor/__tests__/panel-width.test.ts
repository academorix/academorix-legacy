import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ASIDE_PANEL,
  LIST_PANEL,
  SHEET_BELOW,
  SURFACE_MIN,
  clampWidth,
  fitsBeside,
  growSign,
  needsSheet,
  parseOpen,
  parseWidth,
  reconcileOpen,
  resized,
  widthLimit,
} from "../panel-width.ts";

test("the defaults and limits are the owner's: 320 (280 to 420) and 360 (320 to 480)", () => {
  assert.deepEqual(LIST_PANEL, { min: 280, max: 420, default: 320 });
  assert.deepEqual(ASIDE_PANEL, { min: 320, max: 480, default: 360 });
  assert.equal(SURFACE_MIN, 640);
});

test("a width is kept inside its limits, in whole pixels", () => {
  assert.equal(clampWidth(LIST_PANEL, 100), 280);
  assert.equal(clampWidth(LIST_PANEL, 900), 420);
  assert.equal(clampWidth(ASIDE_PANEL, 400.4), 400);
  assert.equal(clampWidth(ASIDE_PANEL, Number.NaN), 360);
});

test("a stored width that is missing or unreadable is the default", () => {
  assert.equal(parseWidth(LIST_PANEL, null), 320);
  assert.equal(parseWidth(LIST_PANEL, ""), 320);
  assert.equal(parseWidth(LIST_PANEL, "banana"), 320);
  assert.equal(parseWidth(LIST_PANEL, "390"), 390);
  assert.equal(parseWidth(LIST_PANEL, "9999"), 420);
});

test("a stored flag is open unless it says 0", () => {
  assert.equal(parseOpen(null), true);
  assert.equal(parseOpen("1"), true);
  assert.equal(parseOpen("0"), false);
  assert.equal(parseOpen(null, false), false);
});

test("the surface keeps 640 px: both panels open only when they fit", () => {
  assert.equal(fitsBeside(1320, 320, 360), true);
  assert.equal(fitsBeside(1319, 320, 360), false);
  assert.equal(widthLimit(LIST_PANEL, 1200, 360), 200);
  assert.equal(widthLimit(LIST_PANEL, 2000, 0), 420);
  assert.equal(widthLimit(LIST_PANEL, 300, 0), 0);
});

test("when both do not fit, the panel opened last stays", () => {
  const base = { list: { open: true, width: 320 }, aside: { open: true, width: 360 } };
  assert.deepEqual(reconcileOpen({ ...base, container: 1400, winner: "list" }), {
    list: true,
    aside: true,
  });
  assert.deepEqual(reconcileOpen({ ...base, container: 1100, winner: "list" }), {
    list: true,
    aside: false,
  });
  assert.deepEqual(reconcileOpen({ ...base, container: 1100, winner: "aside" }), {
    list: false,
    aside: true,
  });
  assert.deepEqual(
    reconcileOpen({
      container: 1100,
      list: { open: false, width: 320 },
      aside: { open: true, width: 360 },
      winner: "list",
    }),
    { list: false, aside: true },
  );
});

test("a drag changes the width but never past the limits or into the surface's 640 px", () => {
  assert.equal(resized(LIST_PANEL, 320, 40, 2000, 360), 360);
  assert.equal(resized(LIST_PANEL, 320, -100, 2000, 360), 280);
  assert.equal(resized(LIST_PANEL, 320, 500, 2000, 360), 420);
  // 1100 wide, aside 360: the list may take 100 px at most, but never under its own 280
  assert.equal(resized(LIST_PANEL, 320, 80, 1100, 360), 280);
  assert.equal(resized(ASIDE_PANEL, 360, 200, 1300, 0), 480);
});

test("the sheet takes over where one panel at its narrowest would squeeze the surface", () => {
  assert.equal(SHEET_BELOW, 920);
  assert.equal(needsSheet(919), true);
  assert.equal(needsSheet(920), false);
});

test("the sides swap in a right-to-left page", () => {
  assert.equal(growSign("start", "ltr"), 1);
  assert.equal(growSign("end", "ltr"), -1);
  assert.equal(growSign("start", "rtl"), -1);
  assert.equal(growSign("end", "rtl"), 1);
});
