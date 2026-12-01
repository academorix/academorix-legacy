import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  emptyHistory,
  nudge,
  profileEventMaps,
  pushTag,
  redoTag,
  sessionClock,
  undoTag,
} from "../event-map-model";

describe("tag history", () => {
  it("undoes the last tag, then redoes it", () => {
    const h = pushTag(pushTag(emptyHistory, "a"), "b");
    const u = undoTag(h);
    assert.deepEqual(u, { id: "b", next: { done: ["a"], undone: ["b"] } });
    const r = redoTag(u!.next);
    assert.deepEqual(r, { id: "b", next: { done: ["a", "b"], undone: [] } });
  });

  it("has nothing to undo or redo when empty", () => {
    assert.equal(undoTag(emptyHistory), null);
    assert.equal(redoTag(emptyHistory), null);
  });

  it("clears redo when a new tag is made", () => {
    const u = undoTag(pushTag(emptyHistory, "a"))!.next;
    assert.deepEqual(pushTag(u, "c"), { done: ["c"], undone: [] });
  });
});

describe("sessionClock", () => {
  const start = "2026-10-23T16:00:00.000Z";
  const end = "2026-10-23T17:30:00.000Z";
  it("counts from the start", () => {
    assert.equal(sessionClock(start, end, Date.parse("2026-10-23T16:10:00.000Z")), 600_000);
  });
  it("is 0 before the start and stops at the end", () => {
    assert.equal(sessionClock(start, end, Date.parse("2026-10-23T15:00:00.000Z")), 0);
    assert.equal(sessionClock(start, end, Date.parse("2026-10-24T09:00:00.000Z")), 5_400_000);
  });
});

describe("nudge", () => {
  it("moves the marker and clamps it to the map", () => {
    assert.deepEqual(nudge({ x: 0.5, y: 0.5 }, "ArrowRight"), { x: 0.52, y: 0.5 });
    assert.deepEqual(nudge({ x: 0.5, y: 0.01 }, "ArrowUp"), { x: 0.5, y: 0 });
    assert.equal(nudge({ x: 0.5, y: 0.5 }, "Enter"), null);
  });
});

describe("profile event maps (ACA-315)", () => {
  const ev = (voided = false) => ({ id: "e", voided });
  it("shows only sports with a map and a live tag, without the voided tags", () => {
    const out = profileEventMaps([
      { sportKey: "football", events: [ev(), ev(true)] },
      { sportKey: "basketball", events: [ev(true)] },
      { sportKey: "swimming", events: [ev()] },
    ]);
    assert.deepEqual(
      out.map((m) => [m.view.sportKey, m.events.length]),
      [["football", 1]],
    );
    assert.equal(out[0]!.config.surface, "football-11-half");
  });

  it("shows nothing when there is nothing tagged", () => {
    assert.deepEqual(profileEventMaps([]), []);
  });
});
