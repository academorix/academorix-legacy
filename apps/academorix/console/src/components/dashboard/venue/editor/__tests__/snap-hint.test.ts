import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addBuilding,
  addSpace,
  emptyVenue,
  resizeRectByHandle,
  snapPoint,
  withParts,
} from "@academorix/venue-geometry";

import { isOutdoorSpace } from "../snap-hint.ts";

function model() {
  let m = emptyVenue("V", [120, 80]);
  m = addBuilding(m, [80, 10, 30, 20], {
    id: "b1",
    name: "Hall",
    level: { name: "Ground", short: "G", height: 4 },
  });
  m = addSpace(m, "padel", [30, 15], { id: "a" }); // outdoors, x 20..40
  m = addSpace(m, "padel", [60, 15], { id: "c" }); // outdoors, x 50..70
  return m;
}

test("a space with no building is outdoors, an unknown space is undefined", () => {
  const m = model();
  assert.equal(isOutdoorSpace(m, "a"), true);
  assert.equal(isOutdoorSpace(m, "nope"), undefined);
});

test("a space inside a building is not outdoors", () => {
  const m = model();
  const inside = {
    ...m,
    spaces: m.spaces.map((s) => (s.id === "a" ? { ...s, buildingId: "b1" } : s)),
  };
  assert.equal(isOutdoorSpace(inside, "a"), false);
});

test("resizing an outdoor space snaps to its outdoor neighbour while an upper level is shown", () => {
  const m = model();
  const a = m.spaces.find((s) => s.id === "a")!;
  // the pointer drags a's east edge to 49.7: c's west edge (50) is 0.3 m away
  const pt = snapPoint(m, [49.7, 15], {
    ignore: withParts(m, "a"),
    level: 1,
    grid: 0,
    outdoor: isOutdoorSpace(m, "a"),
  });
  const rect = resizeRectByHandle(a.rect, a.rotation, "e", pt.point);
  assert.equal(rect[0] + rect[2], 50);
});
