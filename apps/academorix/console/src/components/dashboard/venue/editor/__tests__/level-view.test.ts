import assert from "node:assert/strict";
import { test } from "node:test";

import { addBuilding, addLevel, addSpace, emptyVenue, type VenueModel } from "@academorix/venue-geometry";

import {
  activeBuilding,
  buildingAt,
  levelOf,
  multiLevelBuildings,
  snapLevel,
  spaceShown,
  splitSpaces,
} from "../level-view.ts";

/** Two towers of two levels each, a room on every level, and a pitch outdoors. */
function twoTowers(): VenueModel {
  let m = emptyVenue("Towers", [100, 60]);
  m = addBuilding(m, [10, 10, 30, 20], { id: "b1" });
  m = addLevel(m, "b1", "First", "1", 4);
  m = addBuilding(m, [60, 10, 30, 20], { id: "b2" });
  m = addLevel(m, "b2", "First", "1", 4);
  m = addSpace(m, "multi-use", [25, 20], { id: "r1", buildingId: "b1", level: 0 });
  m = addSpace(m, "multi-use", [25, 20], { id: "r2", buildingId: "b1", level: 1 });
  m = addSpace(m, "multi-use", [75, 20], { id: "r3", buildingId: "b2", level: 0 });
  m = addSpace(m, "multi-use", [75, 20], { id: "r4", buildingId: "b2", level: 1 });
  m = addSpace(m, "football", [50, 45], { id: "pitch" });
  return m;
}

const ids = (list: { id: string }[]) => list.map((s) => s.id).sort();

test("a building shows its ground level until told otherwise, and never a level it does not have", () => {
  const m = twoTowers();
  const b1 = m.buildings[0]!;
  assert.equal(levelOf({}, b1), 0);
  assert.equal(levelOf({ b1: 1 }, b1), 1);
  assert.equal(levelOf({ b1: 9 }, b1), 1);
  assert.equal(levelOf({ b1: -3 }, b1), 0);
});

test("each building keeps its own level: choosing one tower's first floor leaves the other on the ground", () => {
  const m = twoTowers();
  const { shown, faint } = splitSpaces(m, { b1: 1 });
  assert.deepEqual(ids(shown), ["pitch", "r2", "r3"]);
  assert.deepEqual(ids(faint), ["r1", "r4"]);
  const both = splitSpaces(m, { b1: 1, b2: 1 });
  assert.deepEqual(ids(both.shown), ["pitch", "r2", "r4"]);
});

test("outdoor spaces are drawn on every level", () => {
  const m = twoTowers();
  assert.equal(spaceShown(m, { b1: 1, b2: 1 }, "pitch"), true);
  assert.equal(spaceShown(m, {}, "pitch"), true);
  assert.equal(spaceShown(m, {}, "nobody"), false);
});

test("the toolbar speaks for the chosen building, else the building of the chosen space, else the first tall one", () => {
  const m = twoTowers();
  assert.equal(activeBuilding(m, null)?.id, "b1");
  assert.equal(activeBuilding(m, { type: "building", id: "b2" })?.id, "b2");
  assert.equal(activeBuilding(m, { type: "space", id: "r4" })?.id, "b2");
  assert.equal(activeBuilding(m, { type: "space", id: "pitch" })?.id, "b1");
  assert.equal(activeBuilding(emptyVenue("Flat", [40, 40]), null), null);
  assert.equal(multiLevelBuildings(m).length, 2);
});

test("snapping works on the floor of what is moved, else of the building under the pointer, else the ground", () => {
  const m = twoTowers();
  assert.equal(snapLevel(m, { b1: 0 }, ["r2"], [0, 0]), 1);
  assert.equal(snapLevel(m, { b2: 1 }, [], [75, 20]), 1);
  assert.equal(snapLevel(m, { b2: 1 }, [], [5, 50]), 0);
  assert.equal(buildingAt(m, [25, 20])?.id, "b1");
  assert.equal(buildingAt(m, [5, 50]), null);
});
