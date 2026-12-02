#!/usr/bin/env node
/*
 * Coach Studio on the approved canvas (StudioMap2, CoachStudioMap; ui.md "Coach Studio on the
 * approved canvas"): the Studio sections and their addresses, which section an address belongs
 * to, the access answer read from the server's refusal (never a role name), and the hub frame
 * rendered with React DOM server through Vite's SSR module runner: the section tabs as links with
 * the current one selected, and the viewer's no-access state naming who can give access.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer, defaultServerConditions } from "vite";

import { testStrings } from "../strings-plugin.mjs";

import {
  STUDIO_EDITOR_KINDS,
  STUDIO_SECTIONS,
  studioAccessOf,
  studioEditorReturn,
  studioSectionHref,
  studioSectionOf,
} from "../../src/components/studio/studio-sections.ts";
import { openThreadCount } from "../../src/components/studio/board-operations.ts";
import { followable, followState, sameView } from "../../src/components/studio/v2/follow-model.ts";
import {
  amendHistory,
  continuesTyping,
  fitRows,
  historyOf,
  planTimeline,
  pushHistory,
  redoHistory,
  undoHistory,
} from "../../src/components/studio/v2/plan-model.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(ROOT, "src");
const read = (p) => readFileSync(join(SRC, p), "utf8");

test("the Studio sections, in the canvas order, each with its own address", () => {
  assert.deepEqual(
    [...STUDIO_SECTIONS],
    ["home", "drills", "curricula", "season", "formations", "eventMap"],
  );
  assert.deepEqual(
    STUDIO_SECTIONS.map((s) => studioSectionHref(s)),
    [
      "/studio",
      "/studio/drills",
      "/studio/curricula",
      "/studio/season",
      "/studio/formations",
      "/studio/event-map",
    ],
  );
  // The season plan is per team once one is known; the id is in the path, encoded.
  assert.equal(studioSectionHref("season", "tea_1"), "/studio/season/tea_1");
  assert.equal(studioSectionHref("drills", "tea_1"), "/studio/drills");
});

test("an address belongs to one section; the editors belong to Studio home", () => {
  assert.equal(studioSectionOf("/studio"), "home");
  assert.equal(studioSectionOf("/studio/"), "home");
  assert.equal(studioSectionOf("/studio/drills"), "drills");
  assert.equal(studioSectionOf("/studio/curricula"), "curricula");
  assert.equal(studioSectionOf("/studio/season"), "season");
  assert.equal(studioSectionOf("/studio/season/tea_1"), "season");
  assert.equal(studioSectionOf("/studio/formations"), "formations");
  assert.equal(studioSectionOf("/studio/event-map"), "eventMap");
  for (const k of STUDIO_EDITOR_KINDS) assert.equal(studioSectionOf(`/studio/${k}/x_1`), "home");
  assert.equal(studioSectionOf("/development/drills"), null);
  assert.equal(studioSectionOf("/studio-other"), null);
});

test("access comes from the server's refusal of the teams read, never a role", () => {
  const permission = (e) => e?.code === "permission_denied";
  assert.equal(studioAccessOf({ isLoading: true, error: null }, permission), "loading");
  assert.equal(studioAccessOf({ isLoading: false, error: null }, permission), "allowed");
  assert.equal(
    studioAccessOf({ isLoading: false, error: { code: "permission_denied" } }, permission),
    "denied",
  );
  assert.equal(
    studioAccessOf({ isLoading: false, error: { code: "unavailable" } }, permission),
    "failed",
  );
  const page = read("components/studio/studio-page.tsx");
  assert.doesNotMatch(page, /consoleRole|role ===|"viewer"/, "no role name decides access");
});

test("every hub page uses the one frame; the hand-made pill nav is gone", () => {
  for (const f of [
    "studio-home.tsx",
    "drill-library.tsx",
    "curricula.tsx",
    "season-plan.tsx",
    "formations-page.tsx",
    "event-map.tsx",
  ]) {
    const src = read(`components/studio/${f}`);
    assert.match(src, /<StudioPage\b/, `${f} renders StudioPage`);
    assert.doesNotMatch(src, /StudioNav|<PageHeader\b/, `${f} has no second header or pill nav`);
  }
  assert.doesNotMatch(read("components/studio/studio-kit.tsx"), /export function StudioNav/);
});

test("the editors are child routes of /studio, opened in the focus modal behind the flag", () => {
  const router = read("app/router.tsx");
  const studio = router.slice(
    router.indexOf('path: "studio",'),
    router.indexOf('path: "studio/drills"'),
  );
  for (const [path, kind] of [
    ["boards/:id", "boards"],
    ["plans/:id", "plans"],
    ["lineups/:id", "lineups"],
  ]) {
    assert.match(studio, new RegExp(`path: "${path.replace("/", "\\/")}"`), `${path} is a child`);
    assert.match(studio, new RegExp(`<StudioEditorFrame kind="${kind}">`));
  }
  const page = read("components/studio/studio-page.tsx");
  assert.match(page, /const v2 = useFlag\("studio\.layout\.v2"\);\n\s+if \(!v2\) return children;/);
  // A route focus sheet: Close, Escape and the scrim leave with replace, back to where it opened.
  assert.match(page, /<Modal\.Backdrop\s+isDismissable\s+isKeyboardDismissDisabled\s+isOpen/);
  assert.match(page, /navigate\(studioEditorReturn\(studioOrigin\), \{ replace: true \}\)/);
  assert.doesNotMatch(page, /navigate\("\/studio"\)/, "never a push back to Studio home");
  // Escape the editor marked handled (it cleared a selection or a tool) never closes the modal.
  assert.match(page, /if \(!e\.defaultPrevented\) close\(\);/);
  assert.match(
    read("components/studio/board-editor.tsx"),
    /if \(selection\.length \|\| tool !== "select"\) e\.preventDefault\(\);/,
  );
  // Flag off: Studio home steps aside so the old full-page editor renders alone.
  assert.match(read("components/studio/studio-home.tsx"), /if \(editorOpen && !v2\) return null;/);
});

test("an editor closes back to the Studio page it was opened from, never to another editor", () => {
  assert.equal(studioEditorReturn(null), "/studio");
  assert.equal(studioEditorReturn("/studio/drills"), "/studio/drills");
  assert.equal(studioEditorReturn("/studio/drills?q=press"), "/studio/drills?q=press");
  assert.equal(studioEditorReturn("/studio/season/tea_1"), "/studio/season/tea_1");
  assert.equal(studioEditorReturn("/studio/boards/brd_1"), "/studio");
  assert.equal(studioEditorReturn("/settings"), "/studio");
});

test("the Comments tab counts open threads once: top-level, not deleted, not resolved", () => {
  const c = (id, extra = {}) => ({
    id,
    deleted: false,
    parentId: null,
    resolvedAt: null,
    ...extra,
  });
  const pages = [
    { pinned: [c("a")], comments: [c("a"), c("b"), c("r", { parentId: "a" })] },
    { pinned: [], comments: [c("d", { deleted: true }), c("e", { resolvedAt: "2026-11-28" })] },
  ];
  assert.equal(openThreadCount(pages), 2);
  assert.equal(openThreadCount([]), 0);
});

test("the board header on the canvas: Present, the More menu, Focus, offline and a reader's rail", () => {
  const editor = read("components/studio/board-editor.tsx");
  assert.match(editor, /aria-keyshortcuts="Shift\+P"/);
  assert.match(editor, /present=\{presentButton\}/);
  for (const id of ["duplicate", "focus", "shortcuts", "archive"])
    assert.match(editor, new RegExp(`<Dropdown\\.Item[^>]*id="${id}"`), `More has ${id}`);
  // Archive is last and only for an editor; Duplicate only for an editor.
  const more = editor.slice(
    editor.indexOf("const moreMenu = ("),
    editor.indexOf("const presentButton"),
  );
  assert.ok(more.indexOf('id="archive"') > more.indexOf('id="shortcuts"'), "Archive comes last");
  // Danger, last, after a separator (ui.md "Header actions"), never hand-styled.
  assert.match(
    more,
    /\{!readOnly \? <Separator \/> : null\}[\s\S]*<Dropdown\.Item\s+id="archive"[\s\S]*variant="danger"/,
  );
  assert.doesNotMatch(more, /text-danger/);
  assert.match(editor, /archiveItem\.mutateAsync\(\{ kind: "board", id: board\.id \}\)/);
  // Focus hides the side panel; F and Shift+P are single-key shortcuts like the others.
  assert.match(editor, /focus=\{mode === "focus"\}/);
  assert.match(editor, /if \(v2 && e\.shiftKey && k === "p"\)/);
  // Offline: only a dropped connection (never the first "connecting"); the chip has an icon and
  // counts changes made since the drop; the notice names the time.
  assert.match(editor, /const offlineNow = liveOn && live\.state\?\.status === "reconnecting";/);
  assert.match(editor, /<CloudSlash aria-hidden[^>]*\/>\s*<Chip\.Label aria-live="polite">/);
  assert.match(editor, /console\.studio\.v2\.offlineChanges/);
  assert.match(
    editor,
    /offlineChanges = offline \? Math\.max\(0, history\.revision - offline\.revision\) : 0/,
  );
  // A reader's rail is cut down to Select and Pan.
  assert.match(
    editor,
    /groups=\{readOnly \? railGroupsV2\.filter\(\(g\) => g\.id === "select"\) : railGroupsV2\}/,
  );
  // The comments count on the side panel tab.
  assert.match(editor, /panelCounts=\{\{ comments: openThreadCount\(/);
});

test("zoom is one HeroUI ButtonGroup: out, the percentage (back to 100 %), in, Fit (key 0)", () => {
  const overlay = read("components/studio/v2/board-overlay.tsx");
  assert.match(overlay, /<ButtonGroup\b/);
  assert.equal(overlay.match(/aria-keyshortcuts="0"/g)?.length, 1, "one key, one control");
  const order = ["zoomOut", "zoomResetPercent", "zoomIn", "console.studio.board.fit"].map((k) =>
    overlay.indexOf(k),
  );
  assert.ok(
    order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1])),
    "in canvas order",
  );
});

test("the frame: mode tabs are HeroUI Tabs links, the panel is a resizable split, focus hides it", () => {
  const shell = read("components/studio/v2/studio-shell-v2.tsx");
  assert.match(shell, /<StudioLinkTabs<V2Mode>/);
  const tabsSrc = read("components/studio/studio-link-tabs.tsx");
  // Links with aria-current; arrowing only moves focus (manual activation), never navigates.
  assert.match(tabsSrc, /keyboardActivation="manual"/);
  assert.match(tabsSrc, /<LinkTabAnchor \{\.\.\.props\} isCurrent=\{tab\.id === current\} \/>/);
  const anchorSrc = read("components/platform/link-tab-anchor.tsx");
  assert.match(anchorSrc, /aria-current=\{isCurrent \? "page" : undefined\}/);
  assert.doesNotMatch(tabsSrc, /createElement\(/, "no element built around the pressables check");
  assert.doesNotMatch(shell, /<ul\b/, "no hand-made pill list");
  assert.match(shell, /<Resizable autoSaveId="academorix\.studio\.panel"/);
  assert.match(shell, /const tabs = focus\s*\?\s*\[\]/);
});

const block = (id, phase, durationMin) => ({ id, phase, title: id, durationMin });

test("the plan timeline: segments in order, scaled to the session, and whether it fits", () => {
  const blocks = [
    block("w", "warm_up", 15),
    block("d", "drill", 20),
    block("g", "game", 30),
    block("c", "cool_down", 10),
  ];
  const fits = planTimeline(blocks, 75);
  assert.deepEqual(fits.fit, { kind: "fits", total: 75, session: 75 });
  assert.deepEqual(
    fits.segments.map((s) => [s.id, s.start]),
    [
      ["w", 0],
      ["d", 15],
      ["g", 35],
      ["c", 65],
    ],
  );
  assert.equal(Math.round(fits.segments.reduce((n, s) => n + s.share, 0) * 100), 100);
  const over = planTimeline([...blocks, block("x", "drill", 10)], 75);
  assert.deepEqual(over.fit, { kind: "over", total: 85, session: 75, by: 10 });
  // An over-long plan fills the bar; a short one leaves the session's rest empty.
  assert.equal(Math.round(over.segments.reduce((n, s) => n + s.share, 0) * 100), 100);
  const short = planTimeline([block("w", "warm_up", 15)], 60);
  assert.deepEqual(short.fit, { kind: "short", total: 15, session: 60, by: 45 });
  assert.equal(short.segments[0].share, 0.25);
  assert.deepEqual(planTimeline(blocks, null).fit, { kind: "noSession", total: 75 });
  // A zero-minute block draws no segment.
  assert.equal(planTimeline([block("z", "drill", 0)], 30).segments.length, 0);
});

test("the over-time table pairs each block's minutes now and after the fit", () => {
  const now = [block("a", "drill", 20), block("b", "game", 30)];
  const fitted = [block("a", "drill", 18), block("b", "game", 26)];
  assert.deepEqual(fitRows(now, fitted), [
    { id: "a", now: 20, after: 18 },
    { id: "b", now: 30, after: 26 },
  ]);
});

test("the plan's undo history: a change is a step, an identical one is not, redo after undo", () => {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let h = historyOf({ n: 0 });
  h = pushHistory(h, { n: 1 }, same);
  h = pushHistory(h, { n: 1 }, same);
  h = pushHistory(h, { n: 2 }, same);
  assert.equal(h.past.length, 2);
  h = undoHistory(h);
  assert.deepEqual(h.present, { n: 1 });
  h = redoHistory(h);
  assert.deepEqual(h.present, { n: 2 });
  h = undoHistory(undoHistory(undoHistory(h)));
  assert.deepEqual(h.present, { n: 0 });
  // A new change after undo drops the redo branch.
  h = pushHistory(h, { n: 9 }, same);
  assert.equal(h.future.length, 0);
});

test("typing in a plan field is one Undo step per pause, never one per key", () => {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  assert.equal(continuesTyping(null, "title", 0), false);
  assert.equal(continuesTyping({ field: "title", at: 0 }, "title", 400), true);
  assert.equal(continuesTyping({ field: "title", at: 0 }, "title", 1400), false);
  assert.equal(continuesTyping({ field: "title", at: 0 }, "objectives", 100), false);
  let h = historyOf({ title: "" });
  h = pushHistory(h, { title: "P" }, same);
  h = amendHistory(h, { title: "Pr" }, same);
  h = amendHistory(h, { title: "Press" }, same);
  assert.equal(h.past.length, 1);
  assert.deepEqual(undoHistory(h).present, { title: "" });
  // Amending with nothing recorded yet records the first step.
  assert.equal(amendHistory(historyOf({ title: "" }), { title: "A" }, same).past.length, 1);
  const plan = read("components/studio/plan-builder.tsx");
  assert.match(plan, /const setTitle = \(v: string\) => type\("title", \{ title: v \}\);/);
});

test("the session plan opens in the v2 frame with the flag on; the old shell stays for flag off", () => {
  const plan = read("components/studio/plan-builder.tsx");
  assert.match(plan, /const v2 = useFlag\("studio\.layout\.v2"\);/);
  assert.match(plan, /if \(v2\) \{[\s\S]*<StudioShellV2[\s\S]*activeMode="plan"/);
  assert.match(plan, /<CoachStudioShell\b/, "flag off keeps the old shell");
  // Header: Undo / Redo from the plan's history, Save plan with ⌘S, More holds Archive plan.
  assert.match(plan, /onUndo: \(\) => setHist\(undoHistory\)/);
  assert.match(plan, /aria-keyshortcuts="Control\+S Meta\+S"/);
  assert.match(plan, /console\.studio\.planV2\.archivePlan/);
  // More holds Shortcuts, then Archive plan (danger, after a separator).
  const more = plan.slice(plan.indexOf("const more = ("), plan.indexOf("const shortcutsCard"));
  assert.ok(more.indexOf('id="shortcuts"') < more.indexOf('id="archive"'));
  assert.match(more, /<Separator \/>[\s\S]*variant="danger"/);
  // The drills column is a section (not a nav landmark) and a narrow window reaches it in a sheet.
  assert.doesNotMatch(plan, /<nav\b/);
  assert.match(plan, /onPress=\{\(\) => setDrillsSheet\(true\)\}/);
  assert.match(plan, /<OverlaySheet[\s\S]*isOpen=\{drillsSheet\}[\s\S]*\{drillsList\}/);
  // The canvas parts: timeline bar, block cards, the over-time table, a drill column.
  for (const part of ["<PlanTimelineBar", "<PlanBlockCard", "<PlanFitTable", "<PlanDrillTile"])
    assert.ok(plan.includes(part), part);
  const parts = read("components/studio/v2/plan-parts.tsx");
  assert.match(parts, /<NumberStepper\b/);
  assert.match(parts, /<Slider\b[\s\S]*maxValue=\{5\}[\s\S]*minValue=\{1\}/);
  assert.match(parts, /intensityWord\(t, intensity\)/, "intensity is said in words");
  // Phase and intensity words in the reader's language; phases marked by chart tokens, never a
  // status tone with text on it.
  for (const f of ["v2/plan-parts.tsx", "plan-builder.tsx", "drill-library.tsx", "curricula.tsx"]) {
    const src = read(`components/studio/${f}`);
    assert.doesNotMatch(src, /PLAN_PHASE_LABEL|INTENSITY_LABEL|DRILL_CATEGORY_LABEL/, f);
    assert.doesNotMatch(src, /\} min\b/, `${f} says minutes through the catalogue`);
  }
  assert.doesNotMatch(parts, /bg-warning|bg-accent\b|text-accent-foreground/);
  assert.match(parts, /border-t-\[var\(--chart-4\)\]/);
});

test("the lineup opens in the v2 frame with the Lineup tab current; flag off keeps the old shell", () => {
  const lineup = read("components/studio/lineup-builder.tsx");
  assert.match(lineup, /if \(v2\)\s*return \([\s\S]*<StudioShellV2[\s\S]*activeMode="lineup"/);
  assert.match(lineup, /<CoachStudioShell\b/);
  assert.match(lineup, /archive\.mutateAsync\(\{ kind: "lineup", id: lineup\.id \}\)/);
  for (const f of ["plan-builder.tsx", "lineup-builder.tsx", "board-editor.tsx"])
    assert.match(
      read(`components/studio/${f}`),
      /inSheet \? \(\s*<StudioEditorClose \/>/,
      `${f} closes the modal`,
    );
});

test("the drill library on the canvas: source segment, mine first, drawn cards, honest states", () => {
  const lib = read("components/studio/drill-library.tsx");
  assert.match(lib, /<ViewSegment<SourceView>/);
  assert.doesNotMatch(lib, /allLabel=\{t\("console\.studio\.drills\.allSources"\)\}/);
  assert.match(
    lib,
    /SOURCE_ORDER: Readonly<Record<DrillSource, number>> = \{ own: 0, academy: 1, template: 2 \}/,
  );
  assert.match(lib, /<DrillCardPreview drill=\{d\} \/>/);
  assert.match(lib, /console\.studio\.drillsV2\.noneMine/);
  assert.match(lib, /console\.studio\.drillsV2\.clearFilters/);
  // Archiving asks first; a read-only drill says who changes it.
  assert.match(lib, /setArchivingId\(open\.id\)/);
  assert.match(lib, /console\.studio\.drillsV2\.(starterNote|academyNote)/);
  assert.match(lib, /href="\/studio\/curricula"/);
});

test("board comments: staff-only head and the Open · Resolved · All filter, open first", () => {
  const comments = read("components/studio/board-comments.tsx");
  assert.match(comments, /console\.studio\.commentsV2\.staffOnly/);
  assert.match(comments, /useState<"open" \| "resolved" \| "all">\("open"\)/);
  assert.match(comments, /show=\{show\}/);
  const panel = read("components/platform/records/activity-panel.tsx");
  assert.match(panel, /show = "all",/, "other records keep every thread");
  assert.match(panel, /show === "all" \|\| \(show === "resolved"\) === Boolean\(c\.resolvedAt\)/);
});

test("share is a popover: the switch with its meaning, what athletes never see, copy, send", () => {
  const share = read("components/studio/share-menu.tsx");
  assert.match(share, /<Popover>/);
  assert.doesNotMatch(share, /<Dropdown\b/);
  assert.match(
    share,
    /<SettingSwitch\b[\s\S]*label=\{t\("console\.studio\.share\.withAthletes"\)\}/,
  );
  assert.match(share, /console\.studio\.shareV2\.neverShown/);
  // Send to team says why it can't be pressed, and is confirmed in a dialog.
  assert.match(share, /isDisabled=\{sendReason !== null\}/);
  assert.match(
    share,
    /\{sendReason \? <p className="type-small text-muted">\{sendReason\}<\/p> : null\}/,
  );
});

test("the context bar: surface as an InlineSelect, two to four shapes as a segment, the step", () => {
  const bar = read("components/studio/v2/context-bar.tsx");
  assert.match(bar, /<InlineSelect\b/);
  assert.match(bar, /const CHIPS = 4;/);
  assert.match(bar, /\{shown\.length >= 2 \? \(\s*<ViewSegment<string>/);
  assert.match(bar, /console\.studio\.v2\.context\.step/);
  assert.match(
    read("components/studio/board-editor.tsx"),
    /step=\{\{ n: active \+ 1, total: content\.frames\.length \+ 1 \}\}/,
  );
});

test("the season plan never shows another team's plan for an unknown team in the address", () => {
  const season = read("components/studio/season-plan.tsx");
  assert.match(season, /const unknownTeam = !!team && !!teams\.data && !known;/);
  assert.match(season, /console\.studio\.season\.unknownTeam"/);
});

test("formation views carry no counts; the count is a line of its own", () => {
  const page = read("components/studio/formations-page.tsx");
  assert.doesNotMatch(page, /formations\.(allCount|academyCount|builtInCount)/);
  assert.match(page, /console\.studio\.formations\.countLine/);
});

test("the Assistant's draft on the canvas: an ActionBar with Keep, Review and Discard, never automatic", () => {
  const bar = read("components/studio/v2/ai-draft-bar.tsx");
  assert.match(bar, /<ActionBar\b[\s\S]*isAttached/);
  assert.match(bar, /<AiMark\b/, "the brand mark, never a sparkle");
  assert.match(bar, /isDisabled=\{!ready\}/, "a changed draft waits; Keep only what is ready");
  const editor = read("components/studio/board-editor.tsx");
  assert.match(editor, /<AiDraftBar\b[\s\S]*ready=\{ai\.keepableIds\.length\}/);
  assert.match(
    editor,
    /const kept = keepDrafts\(ai\.drafts\.filter\(\(d\) => ai\.keepableIds\.includes\(d\.id\)\)\);/,
  );
  // The hand-off from the docked Assistant only fills the box: the coach presses Send.
  const panel = read("components/studio/v2/studio-ai-panel.tsx");
  assert.match(panel, /useState\(initialInstruction\?\.trim\(\)\.slice\(0, 500\) \?\? ""\)/);
  assert.doesNotMatch(panel, /useEffect\([^)]*initialInstruction/);
});

test("inside the focus modal the editor's own floating parts portal into it, never the body", () => {
  const page = read("components/studio/studio-page.tsx");
  assert.match(page, /<div ref=\{setPortal\} data-slot="studio-sheet-portal" \/>/);
  const menu = read("components/studio/studio-context-menu.tsx");
  assert.match(menu, /const container = useStudioPortal\(\);/);
  assert.doesNotMatch(menu, /document\.body/);
  const editor = read("components/studio/board-editor.tsx");
  assert.doesNotMatch(editor, /<\/DragOverlay>,\s*document\.body/);
});

test("Follow: who can be followed, what following shows, and when it ends", () => {
  const viewport = { x: 0, y: 0, w: 52.5, h: 68 };
  const sara = { key: "k1", name: "Sara Nasser", view: { step: 2, viewport } };
  const omar = { key: "k2", name: "Omar", view: null };
  assert.equal(followable(sara), true);
  assert.equal(followable(omar), false);
  assert.deepEqual(followState(null, [sara], 3, null), { kind: "off" });
  assert.deepEqual(followState("k1", [sara], 3, "Sara Nasser"), {
    kind: "following",
    name: "Sara Nasser",
    step: 2,
    viewport,
  });
  // A step past this board's steps is clamped; a leader who left ends it and is named.
  assert.equal(followState("k1", [{ ...sara, view: { step: 9, viewport } }], 3, null).step, 3);
  assert.deepEqual(followState("k1", [omar], 3, "Sara Nasser"), {
    kind: "left",
    name: "Sara Nasser",
  });
  assert.equal(
    sameView({ step: 1, viewport }, { step: 1, viewport: { ...viewport, x: 0.01 } }),
    true,
  );
  assert.equal(sameView({ step: 1, viewport }, { step: 2, viewport }), false);
  const editor = read("components/studio/board-editor.tsx");
  // Esc stops following before anything else and never closes the editor.
  assert.match(
    editor,
    /if \(e\.key === "Escape" && following\) \{\s*\/\/[^\n]*\n\s*e\.preventDefault\(\);/,
  );
  assert.match(editor, /<PeopleOnBoard\b/);
  assert.match(editor, /onViewport=\{setViewport\}/);
});

test("sharing: staff-only notes, what athletes won't see, boards from a video stay with staff", () => {
  const inspector = read("components/studio/inspector.tsx");
  assert.match(inspector, /console\.studio\.inspector\.staffOnly"/);
  assert.match(inspector, /onChange=\{\(v\) => upd\(\{ staffOnly: v \}/);
  const share = read("components/studio/share-menu.tsx");
  assert.match(share, /isDisabled=\{readOnly \|\| !teamId \|\| fromVideo\}/);
  assert.match(share, /console\.studio\.shareV2\.leftOutNotes/);
  const editor = read("components/studio/board-editor.tsx");
  assert.match(editor, /fromVideo=\{board\.origin === "video"\}/);
  assert.match(editor, /staffOnlyNotes=\{staffOnlyNoteCount\(content\)\}/);
});

test("the session strip: the plan this board belongs to, step cards, a Slider scrubber", () => {
  const strip = read("components/studio/v2/step-strip.tsx");
  assert.match(strip, /<ItemCard\b/);
  assert.match(strip, /<Slider\b/);
  assert.match(strip, /console\.studio\.strip\.onThisBoard/);
  assert.match(strip, /aria-current=\{active === k \? "step" : undefined\}/);
  assert.doesNotMatch(strip, /type="range"/, "no bare range input");
  const editor = read("components/studio/board-editor.tsx");
  assert.match(editor, /plan=\{board\.plan\}/);
  assert.match(editor, /plan: `\/studio\/plans\/\$\{board\.plan\.planId\}`/);
});

test("formations: search, format filter, usage, archive that keeps lineups, canvas phase words", () => {
  const page = read("components/studio/formations-page.tsx");
  for (const k of ["search", "formatFilter", "new", "usedIn", "archiveInUse"])
    assert.match(page, new RegExp(`console\\.studio\\.formations\\.${k}"`), k);
  assert.match(page, /archive\.mutateAsync\(\{ kind: "formation", id: archiving\.id \}\)/);
  assert.match(page, /attack: "console\.studio\.formations\.phase\.inPossession"/);
  assert.match(page, /if \(e\.key !== "\/"/, "slash focuses the search");
});

test("drill library: age groups, show more, edited by, plan usage, add to a session plan", () => {
  const lib = read("components/studio/drill-library.tsx");
  for (const k of [
    "allAgeGroups",
    "showMore",
    "editedBy",
    "inPlansValue",
    "addToPlan",
    "archiveInPlans",
  ])
    assert.match(lib, new RegExp(`console\\.studio\\.drillsV2\\.${k}`), k);
  assert.match(lib, /\?addDrill=\$\{encodeURIComponent\(drill\.id\)\}/);
  const plan = read("components/studio/plan-builder.tsx");
  assert.match(plan, /const addDrill = params\.get\("addDrill"\);/);
  assert.match(plan, /next\.delete\("addDrill"\);/, "added once, then the address forgets it");
});

test("the tool rail: one vertical HeroUI ToggleButtonGroup per group, the current tool selected", () => {
  const rail = read("components/studio/v2/tool-rail.tsx");
  assert.match(
    rail,
    /<ToggleButtonGroup\b[\s\S]*orientation="vertical"[\s\S]*selectionMode="single"/,
  );
  assert.match(rail, /<ToggleButton\b/);
  assert.doesNotMatch(rail, /aria-pressed=/, "the group says what is selected");
});

test("below 1024 px the side panel opens in a sheet from a bar of its tabs (with counts)", () => {
  const shell = read("components/studio/v2/studio-shell-v2.tsx");
  assert.match(shell, /<OverlaySheet[\s\S]*placement="bottom"/);
  assert.match(shell, /data-slot="studio-panel-bar"/);
  assert.match(shell, /onPanelTab\(k\);\s*setSheetOpen\(true\);/);
});

test("comment threads are lettered and an orphan thread says its pin is gone", () => {
  const comments = read("components/studio/board-comments.tsx");
  assert.match(comments, /isOrphan: \(id\) => orphans\.has\(id\)/);
  const canvas = read("components/studio/board-canvas.tsx");
  assert.match(canvas, /if \(p\.orphan\) return null;/);
  assert.match(canvas, /<span className="type-data">\{p\.letter\}<\/span>/);
  const panel = read("components/platform/records/activity-panel.tsx");
  assert.match(panel, /console\.activity\.orphan/);
});

test("the AI tab: Pro ChainOfThought steps, Pro PromptSuggestion, lasting paused / off / denied states", () => {
  const panel = read("components/studio/v2/studio-ai-panel.tsx");
  // The two tab-only Pro parts load with the tab (studio-ai-parts.tsx, budget audit A3).
  const parts = read("components/studio/v2/studio-ai-parts.tsx");
  assert.match(parts, /<ChainOfThought\b/);
  assert.match(parts, /<PromptSuggestion\b/);
  assert.match(panel, /<AiSteps\b/);
  assert.match(panel, /<AiSuggestions\b/);
  assert.match(panel, /lazy\(\(\) =>\s*import\("\.\/studio-ai-parts"\)/);
  // A suggestion fills the box; nothing is sent until the coach presses Send.
  assert.match(parts, /onPress=\{\(\) => onPick\(item\.text\)\}/);
  assert.match(panel, /onPick=\{setText\}/);
  assert.match(panel, /budget: "paused"/);
  assert.match(panel, /console\.studio\.ai\.state\.\$\{blocked\}/);
  assert.doesNotMatch(panel, /PLAN_PHASE_LABEL/);
});

let server;
let React;
let renderToStaticMarkup;
let QueryClient;
let QueryClientProvider;
let MemoryRouter;
let ApiProvider;
let ConsoleI18n;
let StudioSectionTabs;
let StudioNoAccess;
let StudioModeTabs;

describe("the hub frame, server-rendered", () => {
  before(async () => {
    server = await createServer({
      plugins: [testStrings()],
      configFile: false,
      root: ROOT,
      logLevel: "error",
      appType: "custom",
      server: { middlewareMode: true, hmr: false, ws: false, watch: null },
      optimizeDeps: { noDiscovery: true, include: [] },
      resolve: {
        conditions: ["academorix-source", ...defaultServerConditions],
        alias: { "@": SRC },
        dedupe: ["react", "react-dom", "@tanstack/react-query", "@heroui/react", "react-router"],
      },
      ssr: {
        noExternal: [/^@academorix\//],
        resolve: {
          conditions: ["academorix-source", ...defaultServerConditions],
          externalConditions: ["academorix-source"],
        },
      },
    });
    const load = (id) => server.ssrLoadModule(id);
    React = await import("react");
    ({ renderToStaticMarkup } = await import("react-dom/server"));
    ({ QueryClient, QueryClientProvider } = await import("@tanstack/react-query"));
    ({ MemoryRouter } = await import("react-router"));
    ({ ApiProvider } = await load("@academorix/api/react"));
    const i18n = await load("/src/components/i18n/i18n.tsx");
    ConsoleI18n = i18n.ConsoleI18n;
    // The catalogues load on demand; English first, as the console does before it paints.
    await i18n.loadCatalog("en");
    ({ StudioSectionTabs, StudioNoAccess } = await load("/src/components/studio/studio-page.tsx"));
    ({ StudioModeTabs } = await load("/src/components/studio/v2/studio-shell-v2.tsx"));
  });

  after(async () => {
    await server?.close();
  });

  const h = (...a) => React.createElement(...a);
  const render = (node, path = "/studio") => {
    const client = new Proxy({}, { get: () => () => new Promise(() => {}) });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return renderToStaticMarkup(
      h(
        QueryClientProvider,
        { client: qc },
        h(
          ApiProvider,
          { client },
          h(ConsoleI18n, null, h(MemoryRouter, { initialEntries: [path] }, node)),
        ),
      ),
    ).replace(/<template[\s\S]*?<\/template>/g, "");
  };
  const tabs = (html) =>
    [...html.matchAll(/<[a-z]+\b[^>]*role="tab"[^>]*>([\s\S]*?)<\/[a-z]+>/g)].map((m) => ({
      tag: m[0],
      text: m[1].replace(/<[^>]*>/g, "").trim(),
    }));

  it("draws the six section tabs in order, the current one selected", () => {
    const html = render(h(StudioSectionTabs, {}), "/studio/drills");
    const list = tabs(html);
    assert.deepEqual(
      list.map((t) => t.text),
      ["Boards and plans", "Drill library", "Curricula", "Season plan", "Formations", "Event maps"],
    );
    const selected = list.filter((t) => /aria-selected="true"/.test(t.tag));
    assert.equal(selected.length, 1);
    assert.equal(selected[0].text, "Drill library");
    // Each tab is a link to its address; the current one is the page (aria-current).
    assert.ok(
      list.every((t) => /^<a\b[^>]*href="\/studio/.test(t.tag)),
      "every tab is a link",
    );
    const current = list.filter((t) => /aria-current="page"/.test(t.tag));
    assert.deepEqual(
      current.map((t) => t.text),
      ["Drill library"],
    );
    const tablist = html.match(/<[a-z]+\b[^>]*role="tablist"[^>]*>/)?.[0] ?? "";
    assert.match(tablist, /aria-label="Coach Studio"/);
  });

  it("marks Season plan current on a team's season plan, and home under an editor", () => {
    const season = tabs(render(h(StudioSectionTabs, {}), "/studio/season/tea_1"));
    assert.equal(season.find((t) => /aria-selected="true"/.test(t.tag))?.text, "Season plan");
    const editor = tabs(render(h(StudioSectionTabs, {}), "/studio/boards/brd_1"));
    assert.equal(editor.find((t) => /aria-selected="true"/.test(t.tag))?.text, "Boards and plans");
  });

  it("tells a viewer who can give access, by the academy's name, never an empty list", () => {
    const html = render(h(StudioNoAccess, { academy: "Elite Sports Academy" }));
    assert.match(html, /data-testid="studio-no-access"/);
    assert.match(html, /Coach Studio is for coaches and academy staff/);
    assert.match(html, /Ask an owner or admin of Elite Sports Academy for Studio access\./);
    const plain = render(h(StudioNoAccess, { academy: null }));
    assert.match(plain, /Ask an owner or admin of your academy for Studio access\./);
  });
  it("draws the mode tabs as tabs, the current mode selected, a mode without a link left out", () => {
    const html = render(
      h(StudioModeTabs, {
        activeMode: "board",
        modeLinks: { plan: "/studio#plans", replay: "/studio/event-map" },
      }),
      "/studio/boards/brd_1",
    );
    const list = tabs(html);
    assert.deepEqual(
      list.map((t) => t.text),
      ["Board", "Plan", "Replay"],
    );
    assert.equal(list.find((t) => /aria-selected="true"/.test(t.tag))?.text, "Board");
    assert.equal(list.find((t) => /aria-current="page"/.test(t.tag))?.text, "Board");
    assert.match(list.find((t) => t.text === "Plan")?.tag ?? "", /href="\/studio#plans"/);
  });
});
