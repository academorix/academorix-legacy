#!/usr/bin/env node
/*
 * Coach Studio v2 (plan §13, ADR 0039; `studio.layout.v2`, `ai.studio.liveParticipant`):
 * every tool of the old layout is reachable in v2, the rail's drag payload and its keyboard
 * alternative, the realistic pitch paints the same colours on screen and in exports in light and
 * dark, the AI cursor and step list, and the flag-off paths in the editor.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  exportPaint,
  grainSpecks,
  paintColours,
  screenPaint,
} from "../../src/components/studio/pitch/realistic-paint.ts";
import {
  decodeRailDrag,
  encodeRailDrag,
  inventoryGaps,
  LEGACY_INVENTORY,
  metresReadout,
  placeAtFocus,
  railGroups,
  railShortcuts,
} from "../../src/components/studio/v2/tool-rail-model.ts";
import {
  aiCursorAt,
  sessionDraftSteps,
  V2_MODES,
  V2_PANEL_TABS,
  workedSeconds,
} from "../../src/components/studio/v2/studio-v2-model.ts";

const ALL_EQUIPMENT = [
  "cone",
  "disc",
  "pole",
  "mannequin",
  "goal",
  "mini_goal",
  "ladder",
  "hurdle",
  "ball",
];
const FIELD = { x: 0, y: 0, w: 105, h: 68 };
const editor = readFileSync(
  new URL("../../src/components/studio/board-editor.tsx", import.meta.url),
  "utf8",
);

test("tool inventory: every pre-existing tool, panel and action is reachable in v2", () => {
  assert.deepEqual(inventoryGaps(ALL_EQUIPMENT), []);
  assert.deepEqual(inventoryGaps(["cone", "disc"]), []);
  const tools = new Set(railGroups(ALL_EQUIPMENT).flatMap((g) => g.items.map((i) => i.tool)));
  for (const t of LEGACY_INVENTORY.tools) assert.ok(tools.has(t), `rail misses ${t}`);
  // The coach token (keyboard C in the old editor, no toolbar button) gets a rail button.
  assert.ok(tools.has("coach"));
});

test("tool inventory: the v2 editor wires every panel the inventory names", () => {
  for (const needle of [
    "inspector: panel",
    "roster: rosterNode",
    "comments: commentsNode",
    "<StudioAiPanel",
    "<ContextBar",
    "<SessionStrip",
    "<BoardOverlay",
    "exportMenu={exportMenu}",
    "share={shareMenu}",
    'setMode("presentation")',
    "setShowKeys",
  ])
    assert.ok(editor.includes(needle), `v2 editor misses ${needle}`);
});

test("rail shortcuts keep the old keys and stay unique", () => {
  const groups = railGroups(ALL_EQUIPMENT);
  const keys = groups.flatMap((g) => g.items.map((i) => i.key).filter(Boolean));
  assert.equal(new Set(keys).size, keys.length);
  const m = railShortcuts(groups);
  assert.equal(m.get("p"), "player");
  assert.equal(m.get("c"), "coach");
  assert.equal(m.get("1"), "arrow:pass");
});

test("drag and drop: only a rail tool that sits at a point decodes", () => {
  const groups = railGroups(ALL_EQUIPMENT);
  assert.equal(decodeRailDrag(encodeRailDrag("player"), groups), "player");
  assert.equal(decodeRailDrag(encodeRailDrag("equip:cone"), groups), "equip:cone");
  // A line tool is not draggable; junk and other apps' drags are ignored.
  assert.equal(decodeRailDrag(encodeRailDrag("arrow:pass"), groups), null);
  assert.equal(decodeRailDrag("not json", groups), null);
  assert.equal(decodeRailDrag(JSON.stringify({ v: 2, tool: "player" }), groups), null);
  assert.equal(decodeRailDrag(null, groups), null);
  // Equipment the sport doesn't offer can't be dropped.
  assert.equal(decodeRailDrag(encodeRailDrag("equip:hurdle"), railGroups(["cone"])), null);
});

test("drag and drop keyboard alternative: Enter places at the focus, else the centre", () => {
  assert.deepEqual(placeAtFocus({ x: 20, y: 30 }, FIELD), { x: 20, y: 30 });
  assert.deepEqual(placeAtFocus(null, FIELD), { x: 52.5, y: 34 });
  // A focus outside the playing area falls back to the centre.
  assert.deepEqual(placeAtFocus({ x: -5, y: 30 }, FIELD), { x: 52.5, y: 34 });
  // Repeated presses don't stack: each nudges 2 m along x.
  const first = placeAtFocus(null, FIELD);
  const second = placeAtFocus(null, FIELD, [first]);
  assert.deepEqual(second, { x: 54.5, y: 34 });
  assert.deepEqual(placeAtFocus(null, FIELD, [first, second]), { x: 56.5, y: 34 });
});

test("the rail's keyboard path calls place-at-focus for draggable tools", () => {
  const rail = readFileSync(
    new URL("../../src/components/studio/v2/tool-rail.tsx", import.meta.url),
    "utf8",
  );
  assert.match(rail, /e\.pointerType === "keyboard"\) onPlaceAtFocus\(i\.tool\)/);
  assert.match(rail, /aria-description=/);
});

test("export matches screen colours in light and dark", () => {
  for (const theme of ["light", "dark"]) {
    assert.equal(exportPaint(theme), screenPaint(theme));
    assert.deepEqual(paintColours(exportPaint(theme)), paintColours(screenPaint("light")));
  }
  const colours = paintColours();
  assert.ok(colours.length > 20);
  for (const c of colours) assert.ok(!c.includes("var("), `${c} is a theme token`);
  // The grain is deterministic: the same board exports the same texture.
  assert.deepEqual(grainSpecks(FIELD), grainSpecks(FIELD));
});

test("the selection readout is in metres to 0.1", () => {
  assert.deepEqual(metresReadout({ x: 52.46, y: 34 }), { x: "52.5", y: "34.0" });
});

test("the AI cursor sits on what it drafts, else mid-field, else hidden", () => {
  const at = new Map([
    ["a", { x: 10, y: 10 }],
    ["b", { x: 20, y: 30 }],
  ]);
  assert.deepEqual(aiCursorAt(["a", "b"], at, FIELD), { x: 15, y: 20 });
  assert.deepEqual(aiCursorAt(["gone"], at, FIELD), { x: 52.5, y: 34 });
  assert.equal(aiCursorAt([], at, FIELD), null);
});

test("the AI step list names counts, never people, and says how long it worked", () => {
  const working = sessionDraftSteps("working", null);
  assert.equal(working.at(-1).state, "working");
  const done = sessionDraftSteps("done", { consented: 9, withheld: 3, blocks: 5 });
  assert.deepEqual(done[0].values, { consented: 9, withheld: 3 });
  assert.ok(done.every((s) => s.state === "done"));
  assert.equal(workedSeconds(1_000, 7_400), 6);
  assert.equal(workedSeconds(5_000, 1_000), 0);
});

test("v2 tabs: Board · Plan · Lineup · Replay and Inspector · Roster · AI · Comments", () => {
  assert.deepEqual([...V2_MODES], ["board", "plan", "lineup", "replay"]);
  assert.deepEqual([...V2_PANEL_TABS], ["inspector", "roster", "ai", "comments"]);
});

test("flag off: studio.layout.v2 off renders the old shell, untouched", () => {
  assert.match(editor, /const v2 = useFlag\("studio\.layout\.v2"\)/);
  // Every v2 render is behind the flag; the old CoachStudioShell return is unconditional after.
  assert.match(editor, /if \(v2 && mode !== "presentation"\)\s*return \(/);
  assert.match(editor, /if \(content\.mode !== "field" && v2\)\s*return \(/);
  assert.match(editor, /<CoachStudioShell/);
  // The realistic pitch only with the flag on.
  assert.match(editor, /surfaceStyle=\{v2 \? "realistic" : "flat"\}/);
});

test("flag off: ai.studio.liveParticipant off shows no AI avatar or cursor and sends nothing", () => {
  assert.match(editor, /const liveAiOn = useFlag\("ai\.studio\.liveParticipant"\)/);
  for (const m of editor.matchAll(/<AiAvatars/g)) {
    const before = editor.slice(Math.max(0, m.index - 30), m.index);
    assert.match(before, /liveAiOn \? $/, "AI avatars render only with the flag on");
  }
  assert.match(editor, /const aiOnBoard = v2 && liveAiOn && !readOnly;/);
  assert.match(editor, /useAgentPresence\(v2 && liveAiOn && !readOnly \? room : null/);
  assert.match(editor, /if \(!liveOn \|\| !aiOnBoard\) return;/);
  assert.match(editor, /const aiCursors = aiOnBoard/);
});

test("Keep goes through keepAiDraft (acceptProposal, source ai) with a valid batch id", () => {
  assert.match(editor, /keepAiDraft\(\s*next,\s*\{ id: newBatchId\(\), ops: d\.ops \}/);
});
