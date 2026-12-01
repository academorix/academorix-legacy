import assert from "node:assert/strict";
import { test } from "node:test";

import { addBuilding, addSpace, emptyVenue, nextSpaceId } from "@academorix/venue-geometry";

import { placeKind } from "../place.ts";

const ctx = (level: number) => ({ level, snap: true, parentId: null });

test("an outdoor drop snaps to an outdoor neighbour while an upper level is edited", () => {
  let m = emptyVenue("V", [120, 80]);
  m = addBuilding(m, [80, 10, 30, 20], {
    id: "b1",
    name: "Hall",
    level: { name: "Ground", short: "G", height: 4 },
  });
  m = addSpace(m, "padel", [30, 15], { id: "a" }); // outdoors, x 20..40
  // a second padel court (20 m wide) dropped with its centre at 50.4: its left edge is 0.4 m from a's right edge
  const r = placeKind(m, "padel", [50.4, 40], ctx(1), nextSpaceId)!;
  assert.ok(r);
  const s = r.model.spaces.find((x) => x.id === r.id)!;
  assert.equal(s.buildingId, null);
  assert.equal(s.rect[0], 40);
});
