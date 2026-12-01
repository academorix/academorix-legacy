import assert from "node:assert/strict";
import { test } from "node:test";

import { addBuilding, addPath, addSpace, emptyVenue } from "@academorix/venue-geometry";

import {
  between,
  cameraFor,
  centredOn,
  everythingBox,
  keepInView,
  plotBox,
  underlayBox,
} from "../plan-bounds.ts";

const LIMITS = { min: 0.4, max: 240 };

test("the plot box is the outline's box", () => {
  const m = emptyVenue("P", [100, 60]);
  const b = plotBox(m);
  assert.equal(b.x1 - b.x0, 100);
  assert.equal(b.y1 - b.y0, 60);
});

test("everything reaches past the plot to a path and the tracing picture", () => {
  let m = emptyVenue("P", [100, 60]);
  m = addBuilding(m, [10, 10, 20, 20], { id: "b1" });
  m = addSpace(m, "football", [50, 30], { id: "s1" });
  m = addPath(m, [
    [-5, -5],
    [20, 20],
  ]);
  const plot = plotBox(m);
  const all = everythingBox(m, null);
  assert.ok(all.x0 <= -5 && all.y0 <= -5);
  assert.ok(all.x1 >= plot.x1 && all.y1 >= plot.y1);
  const withPicture = everythingBox(m, {
    kind: "image",
    at: [-20, -10],
    scale: 0.5,
    pixels: [400, 200],
    units: null,
    visible: true,
  });
  assert.equal(withPicture.x0, -20);
  assert.equal(withPicture.x1, Math.max(all.x1, 180));
});

test("a hidden or sizeless picture adds nothing", () => {
  const base = { kind: "image" as const, at: [0, 0] as [number, number], scale: 1, units: null };
  assert.equal(underlayBox({ ...base, pixels: [10, 10], visible: false }), null);
  assert.equal(underlayBox({ ...base, pixels: null, visible: true }), null);
  assert.equal(underlayBox(null), null);
});

test("the camera frames the box with air round it and stays inside the zoom limits", () => {
  const cam = cameraFor({ x0: 0, y0: 0, x1: 92, y1: 52 }, { w: 1000, h: 600 }, LIMITS);
  assert.equal(cam.cx, 46);
  assert.equal(cam.cy, 26);
  // 92 + 8 m of air across 1000 px, and 52 + 8 m across 600 px: both give 10 px per metre
  assert.equal(cam.ppm, 10);
  const far = cameraFor({ x0: 0, y0: 0, x1: 100000, y1: 1 }, { w: 1000, h: 600 }, LIMITS);
  assert.equal(far.ppm, LIMITS.min);
  const near = cameraFor({ x0: 0, y0: 0, x1: 0, y1: 0 }, { w: 1000, h: 600 }, LIMITS, 0);
  assert.equal(near.ppm, LIMITS.max);
});

test("a flight between two cameras starts and ends on them and zooms in ratio", () => {
  const a = { cx: 0, cy: 0, ppm: 4 };
  const b = { cx: 10, cy: 20, ppm: 16 };
  assert.deepEqual(between(a, b, 0), a);
  assert.deepEqual(between(a, b, 1), b);
  assert.equal(between(a, b, 0.5).ppm, 8);
  assert.deepEqual(centredOn(a, [3, 4]), { cx: 3, cy: 4, ppm: 4 });
});

test("a chosen shape that a resize pushed out of view is brought back, the least it takes", () => {
  const cam = { cx: 50, cy: 30, ppm: 10 };
  const size = { w: 400, h: 300 };
  // inside: nothing moves
  assert.equal(keepInView(cam, size, [50, 30]), cam);
  // 25 m to the right of the centre is 250 px: 50 px past the edge, 40 px of air wanted, so 90 px = 9 m
  const moved = keepInView(cam, size, [75, 30]);
  assert.equal(moved.cx, 59);
  assert.equal(moved.cy, 30);
  assert.equal(moved.ppm, 10);
  const up = keepInView(cam, size, [50, 0]);
  // 30 m above the centre is 300 px up: 150 px above the top edge, plus 40 px of air, is 19 m
  assert.equal(up.cy, 11);
  assert.equal(up.cx, 50);
});
