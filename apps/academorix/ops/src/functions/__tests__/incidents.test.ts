import assert from "node:assert/strict";
import { test } from "node:test";

import {
  declareReady,
  EMPTY_DECLARE,
  hoursAndMinutes,
  incidentCounts,
  isOpen,
  minutesOf,
  severityChange,
  severityTone,
  statusTone,
  suggestedStatus,
} from "../incidents.ts";

/* Ops > Incidents (R1-108d, ACA-1054), the pure model. */

test("tones: severity and status each have one, the words still say it", () => {
  assert.equal(severityTone("critical"), "danger");
  assert.equal(severityTone("major"), "warning");
  assert.equal(severityTone("minor"), "default");
  assert.equal(statusTone("investigating"), "warning");
  assert.equal(statusTone("identified"), "accent");
  assert.equal(statusTone("monitoring"), "accent");
  assert.equal(statusTone("resolved"), "success");
});

test("the update form starts on the next status; resolved stays resolved", () => {
  assert.equal(suggestedStatus("investigating"), "identified");
  assert.equal(suggestedStatus("identified"), "monitoring");
  assert.equal(suggestedStatus("monitoring"), "resolved");
  assert.equal(suggestedStatus("resolved"), "resolved");
  assert.equal(isOpen({ status: "monitoring" }), true);
  assert.equal(isOpen({ status: "resolved" }), false);
});

test("duration: resolved ones end at resolvedAt, open ones at now, never negative", () => {
  const declaredAt = "2026-11-28T09:00:00.000Z";
  assert.equal(minutesOf({ declaredAt, resolvedAt: "2026-11-28T10:15:30.000Z" }), 75);
  assert.equal(
    minutesOf({ declaredAt, resolvedAt: null }, Date.parse("2026-11-28T09:20:00.000Z")),
    20,
  );
  assert.equal(minutesOf({ declaredAt, resolvedAt: "2026-11-28T08:00:00.000Z" }), 0);
  assert.equal(minutesOf({ declaredAt: "nope", resolvedAt: null }), 0);
  assert.deepEqual(hoursAndMinutes(75), { hours: 1, minutes: 15 });
  assert.deepEqual(hoursAndMinutes(5), { hours: 0, minutes: 5 });
});

test("counts: open, open and critical, resolved in the last 30 days", () => {
  const now = Date.parse("2026-11-28T12:00:00.000Z");
  const counts = incidentCounts(
    [
      { status: "investigating", severity: "critical", resolvedAt: null },
      { status: "monitoring", severity: "minor", resolvedAt: null },
      { status: "resolved", severity: "critical", resolvedAt: "2026-11-20T12:00:00.000Z" },
      { status: "resolved", severity: "major", resolvedAt: "2026-09-01T12:00:00.000Z" },
    ],
    now,
  );
  assert.deepEqual(counts, { open: 2, critical: 1, resolved30d: 1 });
});

test("the declare form needs a title and a first update within the limits", () => {
  const limits = { titleMax: 10, bodyMax: 20 };
  assert.equal(declareReady(EMPTY_DECLARE, limits), false);
  assert.equal(
    declareReady({ ...EMPTY_DECLARE, title: "API down", body: "Looking" }, limits),
    true,
  );
  assert.equal(declareReady({ ...EMPTY_DECLARE, title: "  ", body: "Looking" }, limits), false);
  assert.equal(
    declareReady({ ...EMPTY_DECLARE, title: "x".repeat(11), body: "Looking" }, limits),
    false,
  );
  assert.equal(
    declareReady({ ...EMPTY_DECLARE, title: "API", body: "x".repeat(21) }, limits),
    false,
  );
});

test("an update sends a severity only when it changes", () => {
  assert.equal(severityChange("major", "major"), undefined);
  assert.equal(severityChange("major", "critical"), "critical");
});
