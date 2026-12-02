#!/usr/bin/env node
/*
 * Studio Replay (row 12.24): the 2.5D replay of tagged events — order, timing, the arc's ends
 * and the frame markup (made = filled dot, missed = hollow ring + dashed arc + a cross).
 */
import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

import assert from "node:assert/strict";
import { test } from "node:test";

const { FOOTBALL_EVENT_MAP } = await import("@academorix/domain");
const {
  REPLAY_ARC_MS,
  REPLAY_STEP_MS,
  arcOf,
  bezierPoints,
  flight,
  replayDuration,
  replayOrder,
  replaySvg,
} = await import("../../src/components/studio/replay-model.ts");

const ev = (id, sessionId, t, result = "success", from = { x: 0.5, y: 0.3 }) => ({
  id,
  sessionId,
  t,
  result,
  from,
});

test("replays session by session, then by time", () => {
  const order = replayOrder([ev("a", "s1", 900), ev("b", "s2", 10), ev("c", "s1", 100)]);
  assert.deepEqual(
    order.map((e) => e.id),
    ["c", "a", "b"],
  );
});

test("each event flies in turn and the replay holds on the last one", () => {
  assert.equal(replayDuration(0), 0);
  assert.equal(replayDuration(3) > 2 * REPLAY_STEP_MS + REPLAY_ARC_MS, true);
  assert.equal(flight(1, REPLAY_STEP_MS - 1), 0);
  assert.equal(flight(0, REPLAY_ARC_MS / 2), 0.5);
  assert.equal(flight(0, REPLAY_ARC_MS * 3), 1);
});

test("a made arc lands on the target, a miss lands wide of it, and the arc rises", () => {
  const { w } = FOOTBALL_EVENT_MAP.area;
  const made = arcOf(FOOTBALL_EVENT_MAP, ev("a", "s", 0), 0);
  assert.deepEqual([made[2][0], made[2][1]], [w / 2, 0]);
  const miss = arcOf(FOOTBALL_EVENT_MAP, ev("b", "s", 0, "fail"), 1);
  assert.notEqual(miss[2][0], w / 2);
  const pts = bezierPoints(made, 1);
  assert.deepEqual(pts[0], made[0]);
  assert.deepEqual(pts.at(-1), made[2]);
  assert.equal(Math.max(...pts.map((p) => p[2])) > made[0][2] + 1, true);
});

test("a frame is standalone SVG with shape, not only colour, telling made from missed", () => {
  const order = replayOrder([ev("a", "s", 0), ev("b", "s", 1, "fail", { x: 0.2, y: 0.6 })]);
  const start = replaySvg(FOOTBALL_EVENT_MAP, order, 0, "corner");
  assert.match(start, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[-\d. ]+">/);
  assert.equal(start.includes("<circle"), false);
  const end = replaySvg(FOOTBALL_EVENT_MAP, order, replayDuration(2), "side");
  assert.match(end, /fill="none"[^>]*stroke="#ffffff"/); // the miss's hollow ring
  assert.match(end, /stroke-dasharray/); // the miss's dashed arc
  assert.match(end, /<path d="M/); // the miss's cross
  for (const cam of ["corner", "behind", "side"])
    assert.equal(replaySvg(FOOTBALL_EVENT_MAP, order, 0, cam).includes("NaN"), false, cam);
});
