import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canOpenLayer,
  clampWidth,
  closesOnBracket,
  DRAWER_WIDTH_CHOICES,
  FULL_SCREEN_INSET,
  fullScreenWidth,
  offersOpenAsPage,
  parseFullScreen,
  STACK_STEP_BACK,
  steppedBack,
  widthChoiceOf,
  widthChoicesFor,
  widthForChoice,
  withFullScreen,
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

/* ---- ACA-3773: the width menu, the stack step back, "Open as a page", ⌘[ ------------------------- */

test("the width menu offers Narrow 560, Standard 760, Wide 1040 and Full screen", () => {
  assert.deepEqual(
    DRAWER_WIDTH_CHOICES.map((c) => [c.id, c.width]),
    [
      ["narrow", 560],
      ["standard", 760],
      ["wide", 1040],
      ["full", null],
    ],
  );
  assert.deepEqual(widthChoicesFor(1600), ["narrow", "standard", "wide", "full"]);
  // A window too narrow for Wide does not offer it.
  assert.deepEqual(widthChoicesFor(1000), ["narrow", "standard", "full"]);
});

test("the tick sits on the snap the width is at, on Full screen, or nowhere after a drag", () => {
  assert.equal(widthChoiceOf(560, false), "narrow");
  assert.equal(widthChoiceOf(760, false), "standard");
  assert.equal(widthChoiceOf(1040, false), "wide");
  assert.equal(widthChoiceOf(760, true), "full");
  assert.equal(widthChoiceOf(812, false), null);
});

test("a choice sets its width, clamped to the window; Full screen is the window less 12 px a side", () => {
  assert.equal(widthForChoice("standard", 1600), 760);
  assert.equal(widthForChoice("wide", 1000), 936);
  assert.equal(widthForChoice("full", 1600), null);
  assert.equal(FULL_SCREEN_INSET, 12);
  assert.equal(fullScreenWidth(1600), 1576);
  assert.equal(fullScreenWidth(300), 480);
});

test("full screen is remembered per drawer kind", () => {
  assert.deepEqual(parseFullScreen(["athlete", 3, "", "athlete", "invoice"]), [
    "athlete",
    "invoice",
  ]);
  assert.deepEqual(parseFullScreen({ athlete: true }), []);
  assert.deepEqual(withFullScreen(["invoice"], "athlete", true), ["invoice", "athlete"]);
  assert.deepEqual(withFullScreen(["invoice", "athlete"], "athlete", false), ["invoice"]);
});

test("the layer beneath steps back 16 px on its inner side and 12 px top and bottom", () => {
  assert.deepEqual(STACK_STEP_BACK, { inline: 16, block: 12 });
  assert.deepEqual(steppedBack(true), { inline: 16, block: 12 });
  assert.deepEqual(steppedBack(false), { inline: 0, block: 0 });
});

test("a fourth layer is refused and the third offers Open as a page", () => {
  assert.equal(canOpenLayer(4), false);
  const base = { presentation: "overlay" as const, hasHref: true, phone: false };
  assert.equal(offersOpenAsPage({ ...base, depth: 3, recordPeek: false }), true);
  assert.equal(offersOpenAsPage({ ...base, depth: 2, recordPeek: false }), false);
  // A record peek offers it from the first layer.
  assert.equal(offersOpenAsPage({ ...base, depth: 1, recordPeek: true }), true);
  assert.equal(offersOpenAsPage({ ...base, depth: 1, recordPeek: false }), false);
  // Never on a page, a phone sheet, or with nowhere to go.
  assert.equal(offersOpenAsPage({ ...base, depth: 3, recordPeek: false, hasHref: false }), false);
  assert.equal(offersOpenAsPage({ ...base, depth: 3, recordPeek: false, phone: true }), false);
  assert.equal(
    offersOpenAsPage({ ...base, depth: 1, recordPeek: true, presentation: "page" }),
    false,
  );
});

test("⌘[ closes only the top open overlay layer, and not while it asks", () => {
  const top = { isOpen: true, covered: false, presentation: "overlay" as const, asking: false };
  assert.equal(closesOnBracket(top), true);
  assert.equal(closesOnBracket({ ...top, covered: true }), false);
  assert.equal(closesOnBracket({ ...top, isOpen: false }), false);
  assert.equal(closesOnBracket({ ...top, presentation: "page" }), false);
  assert.equal(closesOnBracket({ ...top, asking: true }), false);
});
