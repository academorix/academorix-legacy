import assert from "node:assert/strict";
import { test } from "node:test";

import { inspectorFlag, isBlocking, planConflicts } from "../plan-conflicts.function.ts";

const inspector = {
  officeIds: ["off_a"],
  inARow: 0,
  visits: [{ id: "v1", date: "2026-12-02", time: "10:00", areaId: "area_1" }],
  leave: [{ from: "2026-12-10", to: "2026-12-14" }],
};
const branch = { areaId: "area_1", officeId: "off_a" };
const rotation = { maxInARow: 2, enforced: false };
const base = { inspector, day: "2026-12-02", time: "16:00", visitMinutes: 90, branch, rotation };

test("a clear day and time says nothing", () => {
  assert.deepEqual(planConflicts(base), []);
  assert.deepEqual(planConflicts({ ...base, day: "", time: "" }), []);
});

test("another visit that keeps the inspector busy at that time is a clash, one that does not is not", () => {
  assert.deepEqual(planConflicts({ ...base, time: "10:30" }), [{ code: "clash", time: "10:00" }]);
  assert.deepEqual(planConflicts({ ...base, time: "11:29" }), [{ code: "clash", time: "10:00" }]);
  assert.deepEqual(planConflicts({ ...base, time: "11:30" }), []);
  assert.deepEqual(planConflicts({ ...base, day: "2026-12-03", time: "10:00" }), []);
});

test("a half-typed time or day is not checked", () => {
  assert.deepEqual(planConflicts({ ...base, time: "10:" }), []);
  assert.deepEqual(planConflicts({ ...base, day: "2026-12" }), []);
});

test("leave covers its whole range, ends included", () => {
  for (const day of ["2026-12-10", "2026-12-12", "2026-12-14"])
    assert.deepEqual(planConflicts({ ...base, day, time: "09:00" }), [
      { code: "on_leave", from: "2026-12-10", to: "2026-12-14" },
    ]);
  assert.deepEqual(planConflicts({ ...base, day: "2026-12-15", time: "09:00" }), []);
});

test("one inspector at most twice in a row: a warning, and a refusal once the authority enforces it", () => {
  const twice = { ...inspector, inARow: 2 };
  const warned = planConflicts({ ...base, inspector: twice });
  assert.deepEqual(warned, [{ code: "in_a_row", made: 2, max: 2, enforced: false }]);
  assert.equal(isBlocking(warned[0]!), false);
  const enforced = planConflicts({
    ...base,
    inspector: twice,
    rotation: { maxInARow: 2, enforced: true },
  });
  assert.equal(isBlocking(enforced[0]!), true);
  assert.deepEqual(planConflicts({ ...base, inspector: { ...inspector, inARow: 1 } }), []);
  assert.deepEqual(planConflicts({ ...base, inspector: twice, rotation: undefined }), []);
});

test("a declared conflict blocks; another area that day and an office that is not theirs are said and allowed", () => {
  const declared = planConflicts({ ...base, inspector: { ...inspector, conflict: true } });
  assert.deepEqual(declared, [{ code: "declared_conflict" }]);
  assert.equal(isBlocking(declared[0]!), true);
  const far = planConflicts({ ...base, branch: { areaId: "area_9", officeId: "off_a" } });
  assert.deepEqual(far, [{ code: "other_area", count: 1 }]);
  assert.equal(isBlocking(far[0]!), false);
  const elsewhere = planConflicts({ ...base, branch: { areaId: "area_1", officeId: "off_z" } });
  assert.deepEqual(elsewhere, [{ code: "outside_office" }]);
  assert.equal(isBlocking(elsewhere[0]!), false);
});

test("the picker flags a run or a declared conflict before a day is chosen", () => {
  assert.equal(inspectorFlag({ conflict: true, inARow: 0 }, rotation), "declared_conflict");
  assert.equal(inspectorFlag({ inARow: 2 }, rotation), "in_a_row");
  assert.equal(inspectorFlag({ inARow: 1 }, rotation), null);
  assert.equal(inspectorFlag({ inARow: 5 }, undefined), null);
});
