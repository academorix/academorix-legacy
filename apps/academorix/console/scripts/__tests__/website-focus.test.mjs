#!/usr/bin/env node
/*
 * The Website editor follows the owner's work-surface layout (rule version 2, 16 Nov 2026, W1 to
 * W12 in `.claude/worktrees/UI-STANDARD-NOTICE.md`; ui.md 5f): it is a work-surface route of the
 * console shell (the rail folds, no page header, no frame of its own), the place is a breadcrumb
 * and the views one segmented control in the console's top bar (top-bar slots), ONE 48 px toolbar
 * with ONE Filter menu, two panels that DOCK and push the canvas (never float), close fully, are
 * resizable and remembered (per browser and per person), a canvas that never goes under 640 px,
 * details in the aside, Escape clears (also when pressed inside the preview), phones use bottom
 * sheets, panels swap sides in Arabic and the preview never mirrors.
 *
 * The numbers and rules run for real; the screen structure is read from the sources.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  bothFit,
  CANVAS_MIN,
  clampWidth,
  DOCK_MIN_VIEWPORT,
  maxFor,
  PANEL_MS,
  PANEL_WIDTH,
  shownPanels,
} from "../../src/components/platform/work-surface/panel-model.ts";
import { filterSections, SECTION_FILTERS } from "../../src/components/website/editor-filter.ts";

const read = (f) =>
  readFileSync(new URL(`../../src/components/website/${f}`, import.meta.url), "utf8");
// The toolbar and the docked panels are the shared work-surface kit (platform/work-surface).
const kit = (f) =>
  readFileSync(new URL(`../../src/components/platform/work-surface/${f}`, import.meta.url), "utf8");

test("W5: the panels have the rule's widths, the canvas keeps 640 px, motion takes 200 ms", () => {
  assert.deepEqual(PANEL_WIDTH.start, { def: 320, min: 280, max: 420 });
  assert.deepEqual(PANEL_WIDTH.end, { def: 360, min: 320, max: 480 });
  assert.equal(CANVAS_MIN, 640);
  assert.equal(PANEL_MS, 200);
  assert.equal(clampWidth("start", 100), 280);
  assert.equal(clampWidth("start", 9999), 420);
  assert.equal(clampWidth("end", 100), 320);
  assert.equal(clampWidth("end", 9999), 480);
  assert.equal(clampWidth("end", 400.4), 400);
});

test("W5: when both panels do not fit beside 640 px, opening one closes the other", () => {
  // 1416 px row: 320 + 360 leaves 736, so both show.
  assert.equal(bothFit(1416, 320, 360), true);
  assert.deepEqual(
    shownPanels({
      row: 1416,
      startOpen: true,
      endOpen: true,
      startWidth: 320,
      endWidth: 360,
      last: "end",
    }),
    { start: true, end: true },
  );
  // 1076 px row: 320 + 360 leaves 396, so only the one opened last shows (the choices are kept).
  const narrow = { row: 1076, startOpen: true, endOpen: true, startWidth: 320, endWidth: 360 };
  assert.equal(bothFit(1076, 320, 360), false);
  assert.deepEqual(shownPanels({ ...narrow, last: "end" }), { start: false, end: true });
  assert.deepEqual(shownPanels({ ...narrow, last: "start" }), { start: true, end: false });
  // One panel alone shows whenever it was chosen, and nothing is hidden before the row is measured.
  assert.deepEqual(shownPanels({ ...narrow, endOpen: false, last: "end" }), {
    start: true,
    end: false,
  });
  assert.deepEqual(shownPanels({ ...narrow, row: 0, last: "end" }), { start: true, end: true });
  // Dragging a panel wider is stopped where the canvas would go under 640 px.
  assert.equal(maxFor("start", 1416, 360), 416);
  assert.equal(maxFor("start", 1416, 0), 420);
  assert.equal(maxFor("end", 1076, 320), 320, "never below its own minimum");
});

test("W4: ONE Filter menu narrows the section list (any chosen kind), never a row of chips", () => {
  const sections = [
    { id: "a", kind: "hero" },
    { id: "b", kind: "text", hidden: true },
    { id: "c", kind: "programmes" },
    { id: "d", kind: "text" },
  ];
  const none = new Set();
  assert.deepEqual(
    filterSections(sections, none, new Set()).map((s) => s.id),
    ["a", "b", "c", "d"],
    "no filter keeps every section",
  );
  assert.deepEqual(
    filterSections(sections, new Set(["hidden"]), new Set()).map((s) => s.id),
    ["b"],
  );
  assert.deepEqual(
    filterSections(sections, new Set(["live"]), new Set()).map((s) => s.id),
    ["c"],
    "sections filled from the academy's records",
  );
  assert.deepEqual(
    filterSections(sections, new Set(["ai"]), new Set(["d"])).map((s) => s.id),
    ["d"],
  );
  assert.deepEqual(
    filterSections(sections, new Set(["hidden", "ai"]), new Set(["d"])).map((s) => s.id),
    ["b", "d"],
    "checked kinds add up",
  );
  assert.deepEqual([...SECTION_FILTERS], ["hidden", "live", "ai"]);

  const bar = kit("toolbar.tsx");
  assert.equal((bar.match(/<ToolbarFilter\b/g) ?? []).length, 1, "one Filter menu in the toolbar");
  assert.match(bar, /selectionMode="multiple"/);
  assert.match(
    read("editor-toolbar.tsx"),
    /console\.website\.toolbar\.filterCount/,
    "the count is in the button's name",
  );
  for (const f of ["editor-toolbar.tsx", "editor.tsx", "pages-tab.tsx", "top-bar.tsx"])
    assert.doesNotMatch(read(f), /\bTagGroup\b|<Chip\b/, `${f}: no row of chips`);
  assert.doesNotMatch(bar, /\bTagGroup\b|<Chip\b/, "the kit has no row of chips either");
});

test("W4: one 48 px toolbar with the toggles at both ends, one lime primary, panel toggles never primary", () => {
  const bar = kit("toolbar.tsx");
  const editorBar = read("editor-toolbar.tsx");
  assert.match(bar, /role="toolbar"/);
  assert.match(bar, /@container flex h-12 /, "48 px high, answers to its own width");
  assert.doesNotMatch(bar, /flex-wrap/, "one row, never wraps");
  assert.equal((bar.match(/variant="primary"/g) ?? []).length, 0, "the kit draws no primary");
  assert.equal(
    (editorBar.match(/variant="primary"/g) ?? []).length,
    0,
    "Publish is the only primary",
  );
  assert.match(editorBar, /<PublishAction/);
  assert.match(editorBar, /<WorkSurfaceToolbar/, "the editor's toolbar is the shared kit");
  // The kit's order: start toggle, picker, scope, filter, mode, More, primary, end toggle.
  const from = bar.indexOf("export function WorkSurfaceToolbar<");
  const order = [
    'side="start"',
    "{picker}",
    "{scope}",
    "<ToolbarFilter",
    "{mode}",
    "<ToolbarMore",
    "{primary}",
    'side="end"',
  ].map((m) => bar.indexOf(m, from));
  assert.ok(
    order.every((i) => i > 0),
    "every slot is there",
  );
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    "in the rule's order",
  );
  // The editor fills the mode slot with the width switch, then the language.
  assert.ok(
    editorBar.indexOf("console.website.device.label") < editorBar.indexOf("<LanguageSwitch"),
    "width, then language",
  );
  assert.match(editorBar, /<ToolbarPicker/);
  // The toggles are ghost icon buttons with a pressed look and a name that says what they do.
  assert.match(bar, /aria-pressed=\{shown\}/);
  assert.match(bar, /LayoutSideContentLeft/);
  assert.match(bar, /<IconFor[^>]*rtl:-scale-x-100/, "mirrored in Arabic");
  assert.match(editorBar, /startShown/);
  assert.match(editorBar, /endShown/);
  // The language is one menu (no row of language chips) and the width has no words to cut.
  assert.match(editorBar, /asMenu/);
});

test("W1, W2 and W3: a work-surface route; the breadcrumb and the views are in the console top bar", () => {
  const ed = read("editor.tsx");
  // The editor declares the work-surface page kind (the rail folds, no page header, no padding).
  assert.match(ed, /useWorkSurface\(\);/);
  assert.doesNotMatch(ed, /useShellChrome/, "not the bare canvas chrome any more");
  // It is no longer a modal frame over the console: no scrim, no fixed layer, no dialog role.
  assert.doesNotMatch(ed, /SCRIM|website-editor-scrim|aria-modal|role="dialog"|inset-3/);
  assert.doesNotMatch(read("editor-theme.css"), /website-editor-scrim/);
  assert.match(ed, /data-testid="website-editor"/);
  assert.match(ed, /role="region"/);
  assert.match(ed, /<h1 className="sr-only">/, "the only heading is for screen readers");
  // The place, said once, as the console top bar's breadcrumb; the views as ONE segmented control.
  assert.match(ed, /useTopBarSlots\(\{/);
  assert.match(ed, /<WorkSurfaceBreadcrumb/);
  assert.match(
    ed,
    /views: phone \? undefined : <EditorViews surface=\{surface\} onSurface=\{setSurface\} \/>/,
  );
  assert.match(ed, /\{topBarSlots\}/);
  const crumb = ed.slice(ed.indexOf("<WorkSurfaceBreadcrumb"));
  assert.ok(
    crumb.indexOf('t("console.website.title")') < crumb.indexOf("...(pageName ?"),
    "Website, then the page",
  );
  // The editor's own slim bar is gone; its pieces live in the toolbar and the top bar's slots.
  const top = read("top-bar.tsx");
  assert.doesNotMatch(top, /export function TopBar\b/, "no bar of the editor's own");
  assert.doesNotMatch(top, /console\.website\.close/, "no Close: the rail navigates away");
  assert.match(top, /export function EditorViews/);
  const views = top.slice(top.indexOf("<EditorSegment<PreviewSurface>"));
  assert.match(views, /console\.website\.surface\.label/);
  // The four views, in order, are said once in editor-work-surface.ts; the top bar imports them.
  assert.match(
    read("editor-work-surface.ts"),
    /EDITOR_SURFACES = \[\s*"website",\s*"app",\s*"email",\s*"invoice",/,
  );
  assert.match(top, /import \{ EDITOR_SURFACES \} from "\.\/editor-work-surface";/);
  assert.doesNotMatch(top, /type-caption[^"]*text-muted">\{academyName\}/, "no subtitle line");
  // Undo, Redo, the draft's standing and Settings moved into the toolbar's slots.
  const bar = read("editor-toolbar.tsx");
  assert.match(bar, /console\.website\.undo/);
  assert.match(bar, /console\.website\.redo/);
  assert.match(bar, /console\.website\.settings\.open/);
  assert.match(ed, /<StandingChip standing=\{standing\} \/>/);
  // The counts live in the sidebar's head, not in a header over the canvas.
  assert.match(ed, /console\.website\.start\.count/);
  // Leaving the page hands the rail and the breadcrumb back: the shell kit resets both on unmount.
  const slots = readFileSync(
    new URL("../../src/components/platform/work-surface/top-bar-slots.tsx", import.meta.url),
    "utf8",
  );
  assert.match(slots, /setDeclared\?\.\(false\)/);
});

test("W5: both panels dock, push the canvas and close fully; nothing floats over it", () => {
  const panels = kit("docked-panel.tsx");
  assert.match(
    panels,
    /transition-\[width,visibility\] duration-200/,
    "200 ms, the canvas resizes",
  );
  assert.match(panels, /motion-reduce:transition-none/, "no motion with reduced motion");
  assert.match(panels, /width: open \? drawn : 0/, "closes fully, no strip");
  assert.match(panels, /inert=\{!open\}/, "closed: not reachable");
  assert.match(panels, /border-e border-separator/, "1 px inner border at the start panel");
  assert.match(panels, /border-s border-separator/, "1 px inner border at the end panel");
  assert.doesNotMatch(panels, /shadow-/, "no shadow");
  assert.match(panels, /start-0/);
  assert.match(panels, /end-0/);
  assert.doesNotMatch(panels, /\b(left|right|ml|mr|pl|pr)-\d/, "logical properties only");
  // Resizable by pointer and keyboard, with the separator's values for assistive technology.
  assert.match(panels, /role="separator"/);
  assert.match(panels, /aria-valuenow=\{value\}/);
  assert.match(panels, /useMove/);
  // Remembered per browser, with storage failures handled.
  assert.ok((panels.match(/try \{/g) ?? []).length >= 2, "reads and writes are guarded");
  assert.match(
    read("editor.tsx"),
    /EDITOR_PANEL_KEY = "academorix\.website\.editor\.panel"/,
    "the editor keeps its key",
  );
  assert.match(panels, /academorix\.workSurface\.panel/, "the kit's default key");

  const ed = read("editor.tsx");
  assert.equal((ed.match(/<DockedPanel/g) ?? []).length, 2, "one sidebar, one aside");
  assert.match(ed, /side="start"/);
  assert.match(ed, /side="end"/);
  // Both panels come from the kit's one hook (start open by default, the aside closed), which
  // holds the 640 px rule: opening one closes the other when both do not fit.
  assert.match(ed, /useWorkSurfacePanels\(\{ storageKey: EDITOR_PANEL_KEY, docked \}\)/);
  assert.doesNotMatch(ed, /editor-panels|usePanel\(/, "the thin re-exports are gone");
  assert.match(
    panels,
    /bothFit\(rowWidth, start\.width, end\.width\)/,
    "opening one closes the other",
  );
  assert.match(panels, /startDefaultOpen = true/);
  assert.match(panels, /endDefaultOpen = false/);
  assert.ok(!/EditorPreviewBar/.test(ed), "no bar of its own over the preview");
  // The Assistant and the history are tabs of the aside, never an aside of their own or a drawer.
  assert.doesNotMatch(read("assistant-panel.tsx"), /<aside\b|w-\[360px\]/);
  assert.doesNotMatch(read("history.tsx"), /OverlaySheet|EditorDrawer/);
  assert.match(ed, /id: "details"/);
  assert.match(ed, /id: "assistant"/);
  assert.match(ed, /id: "history"/);
  assert.match(read("assistant-notices.tsx"), /requestAssistant\(\)/, "the notice asks the aside");
  // The only things that float are the editor's menus and toasts: no panel is positioned over
  // the canvas (an absolute aside lives inside its own clipped, docked column).
  assert.doesNotMatch(ed, /fixed inset|absolute right|absolute left/);
});

test("W6: the canvas fills everything left, edge to edge", () => {
  const ed = read("editor.tsx");
  assert.match(ed, /<PreviewFrame[\s\S]*?bare/);
  const frame = read("preview-frame.tsx");
  assert.match(frame, /bare && !width \? "" : "rounded-surface ring-1 ring-separator"/);
  assert.match(frame, /compact \|\| bare \|\| !origin/, "no address row over the canvas");
  // Only the samples (Mobile app, Email, Invoice) keep a margin around them.
  assert.match(ed, /surface !== "website" && "p-4"/);
});

test("W7: selecting opens Details in the aside, Escape clears, never a dialog for block settings", () => {
  const ed = read("editor.tsx");
  assert.match(ed, /if \(!selection\) return;\s*setAsideTab\("details"\);\s*openEnd\(\);/);
  assert.match(ed, /useEscapeClears\(selection !== null, \(\) => setSelection\(null\)\)/);
  // Escape pressed inside the preview frame clears too: the bridge's message, from the site origin.
  assert.match(ed, /onEscape=\{\(\) => setSelection\(null\)\}/);
  const frame = read("preview-frame.tsx");
  assert.match(frame, /msg\?\.type === "academorix:escape"/);
  assert.match(frame, /const msg = readPreviewMessage\(e, origin\)/, "the exact origin is checked");
  assert.match(
    frame,
    /e\.source !== frame\.current\?\.contentWindow/,
    "and the message is from our frame",
  );
  const panels = kit("docked-panel.tsx");
  assert.match(panels, /e\.key !== "Escape" \|\| e\.defaultPrevented/);
  // A field, a menu or an overlay keeps its own Escape.
  assert.match(panels, /input, textarea, select/);
  assert.match(panels, /sheet-backdrop/);
});

test("W10: below 1000 px the list and the settings are bottom sheets and the canvas is the screen", () => {
  assert.equal(DOCK_MIN_VIEWPORT, 1000);
  const ed = read("editor.tsx");
  assert.match(ed, /const docked = useMediaQuery\(`\(min-width: \$\{DOCK_MIN_VIEWPORT\}px\)`\)/);
  assert.match(ed, /\{!docked \? \(/);
  assert.equal(
    (ed.match(/<OverlaySheet/g) ?? []).length,
    2,
    "the list sheet and the settings sheet",
  );
  // Bottom sheets at any width below 1000 px (not the side drawer of 900 to 999 px).
  assert.equal((ed.match(/placement="bottom"/g) ?? []).length, 2);
  assert.equal((ed.match(/sheetBelow=\{DOCK_MIN_VIEWPORT\}/g) ?? []).length, 2);
  assert.match(ed, /isOpen=\{panels\.start\.shown\}/);
  assert.match(ed, /isOpen=\{panels\.end\.shown\}/);
  // The old phone mode (a read-only preview with a notice) is gone: editing works in the sheets.
  assert.doesNotMatch(ed, /phoneReadOnly/);
  // The width switch has no place on a phone (the canvas is the device); Publish stays in the toolbar.
  assert.match(read("editor-toolbar.tsx"), /website && !compact \?/);
  assert.match(ed, /publish=\{\{ canPublish, going: goingProps/);
});

test("W11: the panels swap sides with the language and the preview never mirrors", () => {
  const panels = kit("docked-panel.tsx");
  assert.match(panels, /const \{ dir \} = useI18n\(\)/);
  assert.match(panels, /\(dir === "rtl" \? -1 : 1\)/, "dragging follows the direction");
  const ed = read("editor.tsx");
  // One flex row in logical order: the start panel first, the canvas, the end panel last.
  const row = ed.slice(ed.indexOf("ref={panels.rowRef}"));
  assert.ok(row.indexOf('side="start"') < row.indexOf("{canvas}"));
  assert.ok(row.indexOf("{canvas}") < row.indexOf('side="end"'));
  // The frame is laid out left to right around the page (it keeps its own direction inside).
  assert.match(read("preview-frame.tsx"), /dir=\{framed \? "ltr" : undefined\}/);
});

test("W7: each person's panels follow them: the user setting, with the browser as first paint", () => {
  const mem = read("use-editor-panel-memory.ts");
  assert.match(mem, /useEffectiveSettings\("user"\)/);
  assert.match(mem, /scope: "user", key: EDITOR_PANELS_KEY/);
  assert.match(mem, /parseEditorPanels\(loadedValue\)/, "a bad or empty value never blocks");
  assert.match(mem, /stringifyEditorPanels\(/);
  assert.match(mem, /requestWorkRailPin\(pref\.rail\)/, "the rail's pin is part of it");
  assert.match(mem, /SAVE_AFTER_MS/, "a drag is one write, not hundreds");
  assert.match(
    mem,
    /if \(readUnsent\(\)\)/,
    "a reload before the write keeps this browser's choice",
  );
  assert.match(read("editor.tsx"), /useEditorPanelMemory\(panels\.start, panels\.end\)/);
  // localStorage stays the fast first paint (the kit's hook reads it before anything arrives).
  assert.match(kit("docked-panel.tsx"), /readStored\(`\$\{KEY\}\.\$\{side\}\.open`\)/);
  // The kit lets a page ask for the pin and hear it, without importing the shell.
  const rail = kit("work-rail.tsx");
  assert.match(rail, /export function requestWorkRailPin/);
  assert.match(rail, /export function onWorkRailPinned/);
});
