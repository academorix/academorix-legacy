import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  advanceAfterMark,
  focusStep,
  markRest,
  registerFigures,
  sameMarks,
  statusForKey,
  tallyMarks,
  turnout,
  unmarkedCount,
} from "../registers-model";

const ids = ["a", "b", "c", "d"];

describe("keys", () => {
  it("maps P, L, A, E in either case and nothing else", () => {
    assert.equal(statusForKey("p"), "present");
    assert.equal(statusForKey("L"), "late");
    assert.equal(statusForKey("a"), "absent");
    assert.equal(statusForKey("E"), "excused");
    assert.equal(statusForKey("x"), null);
    assert.equal(statusForKey("Enter"), null);
  });
  it("moves focus and stops at both ends", () => {
    assert.equal(focusStep(0, "ArrowUp", 4), 0);
    assert.equal(focusStep(3, "ArrowDown", 4), 3);
    assert.equal(focusStep(1, "ArrowDown", 4), 2);
    assert.equal(focusStep(2, "Home", 4), 0);
    assert.equal(focusStep(0, "End", 4), 3);
    assert.equal(focusStep(0, "x", 4), null);
    assert.equal(focusStep(0, "ArrowDown", 0), null);
  });
  it("advances to the next row not yet marked", () => {
    assert.equal(advanceAfterMark(ids, { a: "present", c: "late" }, 0), 1);
    assert.equal(advanceAfterMark(ids, { a: "present", b: "late" }, 0), 2);
    assert.equal(advanceAfterMark(ids, { a: "present", b: "late", c: "absent" }, 1), 3);
    assert.equal(advanceAfterMark(ids, {}, 3), 3);
  });
});

describe("marks", () => {
  it("marks the rest without touching marks already taken", () => {
    const out = markRest(ids, { b: "absent" }, "present");
    assert.deepEqual(out, { a: "present", b: "absent", c: "present", d: "present" });
  });
  it("counts the unmarked", () => {
    assert.equal(unmarkedCount(ids, { a: "late" }), 3);
  });
  it("compares marks athlete by athlete", () => {
    assert.equal(sameMarks({ a: "late" }, { a: "late" }), true);
    assert.equal(sameMarks({ a: "late" }, { a: "absent" }), false);
    assert.equal(sameMarks({ a: "late" }, {}), false);
  });
  it("tallies the roster only and computes the turnout", () => {
    const t = tallyMarks(ids, { a: "present", b: "late", c: "absent", gone: "excused" });
    assert.deepEqual(t, { present: 1, late: 1, absent: 1, excused: 0, unmarked: 1, marked: 3 });
    assert.equal(turnout(t), 2 / 3);
    assert.equal(turnout(tallyMarks(ids, {})), null);
  });
});

describe("registerFigures", () => {
  const row = (status: string, marked: number, present: number) =>
    ({ status, marked, present }) as never;
  it("counts what is to take, late, submitted and confirmed", () => {
    const f = registerFigures([
      row("open", 0, 0),
      row("late", 4, 3),
      row("submitted", 10, 8),
      row("confirmed", 12, 12),
    ]);
    assert.deepEqual(f, {
      toTake: 2,
      late: 1,
      submitted: 1,
      confirmed: 1,
      present: 23,
      marked: 26,
    });
  });
});
