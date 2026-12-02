import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { eligibleStudents, preselectedIds, pruneSelection, toggleId } from "../grading-plan-model";

const students = [
  { enrollmentId: "e1", readyToGrade: true, inSessionId: null },
  { enrollmentId: "e2", readyToGrade: false, inSessionId: null },
  { enrollmentId: "e3", readyToGrade: true, inSessionId: "g1" },
  { enrollmentId: "e4", readyToGrade: true, inSessionId: null },
];

describe("grading plan students", () => {
  it("offers only ready students who wait in no other grading", () => {
    assert.deepEqual(
      eligibleStudents(students).map((s) => s.enrollmentId),
      ["e1", "e4"],
    );
  });
  it("starts with every eligible student ticked", () => {
    assert.deepEqual(preselectedIds(students), ["e1", "e4"]);
    assert.deepEqual(preselectedIds([]), []);
  });
  it("drops ticks that stopped being eligible", () => {
    assert.deepEqual(pruneSelection(["e1", "e3", "zz"], students), ["e1"]);
  });
  it("toggles without duplicates", () => {
    assert.deepEqual(toggleId(["e1"], "e4", true), ["e1", "e4"]);
    assert.deepEqual(toggleId(["e1", "e4"], "e1", false), ["e4"]);
    assert.deepEqual(toggleId(["e1"], "e1", true), ["e1"]);
  });
});
