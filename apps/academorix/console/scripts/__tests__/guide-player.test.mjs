#!/usr/bin/env node
/*
 * The one guide player (plan ai-full-scope §15): steps, route changes, waiting for an anchor,
 * press steps, RTL (arrows and placement), reduced motion and announcements; AI guide blocks map
 * to player steps through the UI registry (route ids, never URLs).
 */
import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

import assert from "node:assert/strict";
import { test } from "node:test";

const {
  ANCHOR_WAIT_MS,
  arrowStep,
  bubblePlacement,
  playerReducer,
  scrollBehaviour,
  startPlayer,
  stepAnnouncement,
} = await import("../../src/components/walkthroughs/guide-player-model.ts");

const steps = [
  { kind: "navigate", path: "/finance/invoices", title: "Go to Invoices" },
  {
    kind: "spotlight",
    path: "/finance/invoices",
    anchor: "invoices.statusFilter",
    title: "Filter",
  },
  {
    kind: "wait_for_action",
    path: "/finance/invoices",
    anchor: "invoices.sendReminder",
    title: "Press Send reminder",
  },
  { kind: "spotlight", path: null, anchor: "header.help", title: "Help" },
];
const step = (s, e, where = "/finance/invoices") => playerReducer(steps, s, e, where);

test("a step on another route waits for the route, then for its anchor", () => {
  let s = startPlayer(steps, "/");
  assert.deepEqual(s, { index: 0, phase: "route", ended: null });
  s = step(s, { type: "routeReady" });
  assert.equal(s.phase, "shown"); // a navigate step shows as soon as the page is there
  s = step(s, { type: "next" });
  assert.deepEqual(s, { index: 1, phase: "anchor", ended: null });
  s = step(s, { type: "anchorFound" });
  assert.equal(s.phase, "shown");
});

test("waiting for an anchor that never shows: the bubble shows centred, never skipped", () => {
  assert.ok(ANCHOR_WAIT_MS >= 1000);
  let s = { index: 2, phase: "anchor", ended: null };
  s = step(s, { type: "anchorMissing" });
  assert.equal(s.phase, "shown");
  assert.equal(s.missing, true);
  // With the control missing, Next works even on a press step.
  assert.equal(step(s, { type: "next" }).index, 3);
});

test("a press step goes on only after the person presses the control themself", () => {
  let s = { index: 2, phase: "shown", ended: null };
  assert.equal(step(s, { type: "next" }), s, "Next can't skip past it");
  s = step(s, { type: "anchorPressed" });
  assert.equal(s.index, 3);
  assert.equal(s.phase, "anchor");
});

test("Back, Later and the end", () => {
  let s = { index: 1, phase: "shown", ended: null };
  assert.equal(step(s, { type: "back" }).index, 0);
  assert.equal(step(s, { type: "later" }).ended, "later");
  s = { index: 3, phase: "shown", ended: null };
  assert.equal(step(s, { type: "next" }).ended, "done");
  assert.equal(startPlayer(steps, "/finance/invoices", 9).index, 3, "resume clamps");
});

test("RTL: arrows follow reading order and the bubble aligns to the control's start edge", () => {
  assert.equal(arrowStep("ArrowRight", "ltr"), 1);
  assert.equal(arrowStep("ArrowLeft", "rtl"), 1);
  assert.equal(arrowStep("ArrowRight", "rtl"), -1);
  assert.equal(arrowStep("Enter", "ltr"), 0);
  const rect = { top: 100, left: 600, width: 100, height: 40 };
  const vp = { width: 1200, height: 800 };
  const size = { width: 300, height: 160 };
  assert.deepEqual(bubblePlacement(rect, vp, size, "ltr"), { top: 152, left: 600, side: "below" });
  assert.deepEqual(bubblePlacement(rect, vp, size, "rtl"), { top: 152, left: 400, side: "below" });
  // Near the bottom it goes above; off-screen it is clamped to the 16px gutter.
  assert.equal(bubblePlacement({ ...rect, top: 700 }, vp, size, "ltr").side, "above");
  assert.equal(bubblePlacement({ ...rect, left: 1150 }, vp, size, "ltr").left, 884);
  assert.equal(bubblePlacement(null, vp, size, "rtl").side, "centre");
});

test("reduced motion: no smooth scrolling", () => {
  assert.equal(scrollBehaviour(true), "auto");
  assert.equal(scrollBehaviour(false), "smooth");
});

test("each step is announced with its place in the guide", () => {
  assert.equal(
    stepAnnouncement(
      { kind: "spotlight", path: null, title: "Help", body: "Ask us anything" },
      3,
      4,
      (n, total) => `Step ${n} of ${total}`,
    ),
    "Help. Step 4 of 4. Ask us anything",
  );
});
