#!/usr/bin/env node
/*
 * The shared work-surface kit (owner rule of 16 Nov 2026, W1 to W12 in
 * `.claude/worktrees/UI-STANDARD-NOTICE.md`): the page kind the shell reads, the rail that folds
 * and opens over the content, the top-bar slots, the bottom-sheet placement, the toolbar and the
 * docked panels. The numbers and the Filter rule run for real; the wiring is read from the sources.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  activeFilterCount,
  filterByAny,
} from "../../src/components/platform/work-surface/filter-model.ts";
import {
  bothFit,
  CANVAS_MIN,
  DOCK_MIN_VIEWPORT,
  maxFor,
  PANEL_MS,
  PANEL_WIDTH,
  shownPanels,
} from "../../src/components/platform/work-surface/panel-model.ts";

const src = (path) =>
  readFileSync(new URL(`../../src/components/${path}`, import.meta.url), "utf8");
const kit = (f) => src(`platform/work-surface/${f}`);

test("the panel model: 320 and 360, resizable ranges, the 640 px canvas rule, 200 ms", () => {
  assert.deepEqual(PANEL_WIDTH.start, { def: 320, min: 280, max: 420 });
  assert.deepEqual(PANEL_WIDTH.end, { def: 360, min: 320, max: 480 });
  assert.equal(CANVAS_MIN, 640);
  assert.equal(PANEL_MS, 200);
  assert.equal(DOCK_MIN_VIEWPORT, 1000);
  assert.equal(bothFit(1416, 320, 360), true);
  assert.equal(bothFit(1076, 320, 360), false);
  // One panel closes when both do not fit: the one opened earlier gives way.
  const narrow = { row: 1076, startOpen: true, endOpen: true, startWidth: 320, endWidth: 360 };
  assert.deepEqual(shownPanels({ ...narrow, last: "end" }), { start: false, end: true });
  assert.deepEqual(shownPanels({ ...narrow, last: "start" }), { start: true, end: false });
  // A panel is never made wide enough to push the surface under 640 px (its own minimum wins).
  assert.equal(maxFor("end", 1100, 320), 320);
  assert.equal(maxFor("end", 2000, 0), 480);
});

test("the Filter rule: checked filters add up, none keeps everything, the count is how many", () => {
  const items = [
    { id: "a", hidden: true, live: false },
    { id: "b", hidden: false, live: true },
    { id: "c", hidden: false, live: false },
  ];
  const match = { hidden: (i) => i.hidden, live: (i) => i.live };
  assert.deepEqual(
    filterByAny(items, new Set(), match).map((i) => i.id),
    ["a", "b", "c"],
  );
  assert.deepEqual(
    filterByAny(items, new Set(["live"]), match).map((i) => i.id),
    ["b"],
  );
  assert.deepEqual(
    filterByAny(items, new Set(["hidden", "live"]), match).map((i) => i.id),
    ["a", "b"],
  );
  assert.equal(activeFilterCount(new Set(["hidden", "live"])), 2);
});

test("W1: a route declares itself a work surface through the shell's own chrome hook", () => {
  const layout = src("dashboard/layout/shell-layout.tsx");
  assert.match(layout, /export function useWorkSurface\(\)/);
  assert.match(layout, /useShellChrome\("canvas", true\)/, "canvas chrome plus the folded rail");
  assert.match(layout, /workSurface: boolean/);
  assert.match(
    layout,
    /setWorkSurface\?\.\(false\)/,
    "reset on unmount: the person's own rail returns",
  );
  const shell = src("dashboard/shell.tsx");
  assert.match(shell, /useWorkRail\(\{/);
  assert.match(shell, /layout\.workSurface && wide && !inSettings/);
  // Pinned open pushes like any open rail; otherwise a work surface is icons.
  assert.match(shell, /!workRail\.pinnedOpen && \(sidebarForced \|\| !sidebarOpen\)/);
  assert.match(shell, /<WorkRailOverlay rail=\{workRail\}>/);
});

test("W1: the rail opens OVER the content and a pin is remembered for work surfaces only", () => {
  const rail = kit("work-rail.tsx");
  assert.match(rail, /fixed inset-y-0 start-0 z-40/, "over the content, at the start edge");
  assert.match(rail, /academorix\.console\.rail\.workSurface\.pinned/);
  assert.ok((rail.match(/try \{/g) ?? []).length >= 2, "storage reads and writes are guarded");
  assert.match(rail, /e\.key !== "Escape"/);
  assert.match(rail, /pinnedOpen: active && pinned/, "a pin only counts on a work surface");
  assert.match(rail, /userId/, "per person");
  assert.doesNotMatch(rail, /\b(left|right|ml|mr|pl|pr)-\d/, "logical properties only");
});

test("W2 and W3: the declared breadcrumb replaces the path one while mounted; views are a slot", () => {
  const slots = kit("top-bar-slots.tsx");
  assert.match(slots, /export function useTopBarSlots/);
  assert.match(slots, /createPortal\(breadcrumb, shell\.breadcrumbEl\)/);
  assert.match(slots, /createPortal\(views, shell\.viewsEl\)/);
  assert.match(slots, /setDeclared\?\.\(false\)/, "restored on unmount");
  const shell = src("dashboard/shell.tsx");
  assert.match(shell, /ref=\{layout\.setBreadcrumbEl\}/);
  assert.match(shell, /ref=\{layout\.setViewsEl\}/);
  assert.match(shell, /lg && !layout\.breadcrumbDeclared/);
  // The views come after the breadcrumb area in the bar.
  assert.ok(shell.indexOf("layout.setBreadcrumbEl") < shell.indexOf("layout.setViewsEl"));
});

test("W10: OverlaySheet takes placement=bottom at any width and a width to force sheets below", () => {
  const sheet = src("dashboard/drawer/overlay-sheet.tsx");
  assert.match(sheet, /placement\?: OverlayPlacementOptions\["placement"\]/);
  assert.match(sheet, /sheetBelow\?: OverlayPlacementOptions\["sheetBelow"\]/);
  assert.match(sheet, /useOverlayPlacement\(\{ placement: placementProp, sheetBelow \}\)/);
  const sizes = src("dashboard/drawer/sizes.ts");
  assert.match(sizes, /if \(options\.placement === "bottom"\) return "bottom"/);
  assert.match(sizes, /options\.sheetBelow \?\? SIDE_PLACEMENT_MIN/);
  assert.match(sizes, /SIDE_PLACEMENT_MIN = 900/, "the default is unchanged");
});

test("W4 and W5: the kit's toolbar and panels are generic and the editor still has its names", () => {
  const bar = kit("toolbar.tsx");
  assert.match(bar, /role="toolbar"/);
  assert.match(bar, /@container flex h-12 /);
  assert.equal((bar.match(/<ToolbarFilter\b/g) ?? []).length, 1, "one Filter menu");
  assert.doesNotMatch(
    bar,
    /console\.website\./,
    "no editor words in the kit: they come in by props",
  );
  const panel = kit("docked-panel.tsx");
  assert.match(panel, /export function useWorkSurfacePanels/);
  assert.match(panel, /duration-200 ease-out motion-reduce:transition-none/);
  assert.doesNotMatch(panel, /console\.website\./);
  // The editor adopted the kit: the thin re-exports at the old paths are gone.
  assert.equal(
    existsSync(new URL("../src/components/website/editor-panels-model.ts", import.meta.url)),
    false,
  );
  assert.equal(
    existsSync(new URL("../src/components/website/editor-panels.tsx", import.meta.url)),
    false,
  );
  assert.match(src("website/editor.tsx"), /useWorkSurfacePanels/);
  assert.match(src("website/editor-toolbar.tsx"), /<WorkSurfaceToolbar/);
  assert.match(src("platform/index.ts"), /export \* from "\.\/work-surface"/);
});
