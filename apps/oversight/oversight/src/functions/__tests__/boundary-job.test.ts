import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyRefusalOf,
  canApplyNow,
  defaultNameColumn,
  findingRows,
  hasRepairable,
  importCount,
  isReading,
  jobPhase,
  missingBeforeApply,
  SHAPES_SHOWN,
  type JobLike,
} from "../boundary-job.function.ts";

const job = (over: Partial<JobLike> = {}): JobLike => ({
  status: "needs_you",
  shapes: 40,
  importable: { asIs: 35, repaired: 38 },
  findings: [],
  projectionNeeded: false,
  options: { nameColumns: ["NAME_EN", "NAME_AR"] },
  can: { apply: true, discard: true },
  ...over,
});

test("a job is reading, failed, found, applied or discarded", () => {
  assert.equal(jobPhase({ status: "reading" }), "reading");
  assert.equal(jobPhase({ status: "failed" }), "failed");
  assert.equal(jobPhase({ status: "ready" }), "found");
  assert.equal(jobPhase({ status: "needs_you" }), "found");
  assert.equal(jobPhase({ status: "applied" }), "applied");
  assert.equal(jobPhase({ status: "discarded" }), "discarded");
});

test("the job is polled only while it has not answered or is being read", () => {
  assert.equal(isReading(null), true);
  assert.equal(isReading(undefined), true);
  assert.equal(isReading({ status: "reading" }), true);
  assert.equal(isReading({ status: "ready" }), false);
  assert.equal(isReading({ status: "failed" }), false);
});

test("findings are rows with their shapes in order, blocking ones first", () => {
  const rows = findingRows([
    { kind: "overlap", shapes: [9, 4], effect: "warns" },
    { kind: "outside_jurisdiction", shapes: [30, 2, 11], effect: "blocks" },
    { kind: "invalid_geometry", shapes: [7], effect: "blocks", fixable: "repair" },
    { kind: "name_collision", shapes: [5, 6], effect: "warns", name: "Al Noor" },
  ]);
  assert.deepEqual(
    rows.map((r) => r.kind),
    ["outside_jurisdiction", "invalid_geometry", "overlap", "name_collision"],
  );
  assert.deepEqual(rows[0]!.shown, [2, 11, 30]);
  assert.equal(rows[1]!.fixable, true);
  assert.equal(rows[2]!.fixable, false);
  assert.equal(rows[3]!.name, "Al Noor");
});

test("a finding on many shapes lists the first and counts the rest", () => {
  const shapes = Array.from({ length: SHAPES_SHOWN + 5 }, (_, i) => i + 1);
  const [row] = findingRows([{ kind: "overlap", shapes, effect: "warns" }]);
  assert.equal(row!.shown.length, SHAPES_SHOWN);
  assert.equal(row!.more, 5);
  assert.equal(row!.count, SHAPES_SHOWN + 5);
});

test("the repair switch is offered only when a finding can be mended", () => {
  assert.equal(hasRepairable([]), false);
  assert.equal(hasRepairable([{ kind: "overlap", shapes: [1], effect: "warns" }]), false);
  assert.equal(
    hasRepairable([{ kind: "invalid_geometry", shapes: [1], effect: "blocks", fixable: "repair" }]),
    true,
  );
});

test("the import waits for a name column and, when the file did not say, a projection", () => {
  const j = job({ projectionNeeded: true });
  assert.deepEqual(missingBeforeApply(j, { nameColumn: null, projection: null }), [
    "name_column",
    "projection",
  ]);
  assert.deepEqual(missingBeforeApply(j, { nameColumn: "NAME_EN", projection: null }), [
    "projection",
  ]);
  assert.deepEqual(missingBeforeApply(j, { nameColumn: "NAME_EN", projection: "EPSG:4326" }), []);
  // A column the file does not have is not a choice.
  assert.deepEqual(missingBeforeApply(job(), { nameColumn: "OTHER", projection: null }), [
    "name_column",
  ]);
  assert.deepEqual(missingBeforeApply(job(), { nameColumn: "NAME_AR", projection: null }), []);
});

test("the count follows the repair switch, and an empty import is not offered", () => {
  assert.equal(importCount(job(), false), 35);
  assert.equal(importCount(job(), true), 38);
  assert.equal(canApplyNow(job(), 35), true);
  assert.equal(canApplyNow(job(), 0), false);
  assert.equal(canApplyNow(job({ status: "reading" }), 35), false);
  assert.equal(canApplyNow(job({ status: "failed" }), 35), false);
  assert.equal(canApplyNow(job({ can: { apply: false, discard: true } }), 35), false);
  assert.equal(defaultNameColumn(job()), "NAME_EN");
  assert.equal(defaultNameColumn(job({ options: { nameColumns: [] } })), null);
});

test("a refused apply is read by its shape", () => {
  assert.deepEqual(applyRefusalOf({ code: "aborted", reason: "stale_revision" }), {
    kind: "stale",
  });
  assert.deepEqual(applyRefusalOf({ code: "failed_precondition", reason: "projection_needed" }), {
    kind: "projection",
  });
  assert.deepEqual(applyRefusalOf({ code: "failed_precondition", reason: "still_reading" }), {
    kind: "still_reading",
  });
  assert.deepEqual(applyRefusalOf({ code: "failed_precondition", reason: "file_failed" }), {
    kind: "file_failed",
  });
  assert.deepEqual(applyRefusalOf({ code: "failed_precondition", reason: "already_applied" }), {
    kind: "already_done",
    as: "applied",
  });
  assert.deepEqual(applyRefusalOf({ code: "failed_precondition", reason: "already_discarded" }), {
    kind: "already_done",
    as: "discarded",
  });
  assert.deepEqual(
    applyRefusalOf({ code: "invalid_argument", details: [{ field: "nameColumn" }] }),
    {
      kind: "name_column",
    },
  );
  assert.deepEqual(applyRefusalOf({ code: "unavailable" }), { kind: "other" });
  assert.equal(applyRefusalOf({ kind: "cancelled" }), null);
});
