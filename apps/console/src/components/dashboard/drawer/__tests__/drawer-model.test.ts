import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canOpenLayer,
  clampWidth,
  draggedWidth,
  inferLayout,
  pageHref,
  wantsPageView,
  isLayerVisible,
  layerSize,
  layersValue,
  nextSnap,
  parseLayers,
  parseStep,
  parseWidths,
  presentsAsPage,
  snapWidth,
  stepValue,
  withLayer,
  withWidth,
} from "../drawer-model.ts";

test("widths clamp to the viewport and snap near 560 / 760 / 1040", () => {
  assert.equal(clampWidth(100, 1600), 480);
  assert.equal(clampWidth(5000, 1600), 1280);
  assert.equal(clampWidth(5000, 900), 836);
  assert.equal(snapWidth(780, 1600), 760);
  assert.equal(snapWidth(900, 1600), 900);
  assert.equal(snapWidth(1030, 1000), 936);
});

test("arrow steps jump to the next snap and stop at the ends", () => {
  assert.equal(nextSnap(560, 1, 1600), 760);
  assert.equal(nextSnap(1040, 1, 1600), 1040);
  assert.equal(nextSnap(560, -1, 1600), 560);
  assert.equal(nextSnap(800, -1, 1600), 760);
});

test("a drag grows toward the page on both sides", () => {
  assert.equal(draggedWidth(560, 1000, 900, "right", 1600), 660);
  assert.equal(draggedWidth(560, 100, 200, "left", 1600), 660);
});

test("remembered widths are validated and the default is not remembered", () => {
  assert.deepEqual(parseWidths({ a: 700, b: 10, c: "x", d: 99999 }), { a: 700 });
  assert.deepEqual(withWidth({ a: 700 }, "a", 560, 560), {});
  assert.deepEqual(withWidth({}, "a", 700, 560), { a: 700 });
});

test("steps: 1-based in the address, first step has none, junk falls back", () => {
  assert.equal(parseStep("2", 3), 1);
  assert.equal(parseStep("9", 3), 0);
  assert.equal(parseStep("x", 3), 0);
  assert.equal(stepValue(0), null);
  assert.equal(stepValue(2), "3");
});

test("layers: dotted ids, at most two, closing a layer closes those above", () => {
  assert.deepEqual(parseLayers("a.b.c"), ["a", "b"]);
  assert.equal(layersValue([]), null);
  assert.deepEqual(withLayer(["a", "b"], 0, null), []);
  assert.deepEqual(withLayer(["a"], 1, "b"), ["a", "b"]);
});

test("the stack: three deep, two visible, the third a full page", () => {
  assert.equal(canOpenLayer(3), true);
  assert.equal(canOpenLayer(4), false);
  assert.equal(layerSize(3, "md"), "full");
  assert.equal(layerSize(2, "md"), "md");
  assert.equal(isLayerVisible(1, 3), false);
  assert.equal(isLayerVisible(2, 3), true);
  assert.equal(isLayerVisible(1, 2), true);
});

test("only record drawers become pages", () => {
  assert.equal(presentsAsPage("page", "drawer", "lg", 1), true);
  assert.equal(presentsAsPage("panel", "drawer", "lg", 1), false);
  assert.equal(presentsAsPage("page", "wizard", "lg", 1), false);
  assert.equal(presentsAsPage("page", "create", "md", 1), false);
  assert.equal(presentsAsPage("page", "workSurface", "xl", 1), false);
  assert.equal(presentsAsPage("page", "drawer", "full", 1), false);
  assert.equal(presentsAsPage("page", "drawer", "md", 2), false);
});

test("create routes keep their layout; ?view=page forces a page for records", () => {
  assert.equal(inferLayout("/athletes/new"), "create");
  assert.equal(inferLayout("/athletes/ath_1"), "drawer");
  assert.equal(presentsAsPage("panel", "drawer", "lg", 1, true), true);
  assert.equal(presentsAsPage("page", "create", "lg", 1, true), false);
  assert.equal(wantsPageView("page"), true);
  assert.equal(pageHref("/athletes/ath_1?tab=a"), "/athletes/ath_1?tab=a&view=page");
});
