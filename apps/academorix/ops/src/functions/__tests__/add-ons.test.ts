import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addOnStatus,
  endAtOf,
  endDateBounds,
  endFormProblem,
  endNoticeKey,
  grantFormProblem,
  grantNoticeKey,
  onPlanKey,
  sourceKey,
  statusChip,
  visibleAddOns,
  type AddOnRowInput,
} from "../add-ons.ts";

const off: AddOnRowInput = {
  id: "own_domain",
  active: false,
  since: null,
  source: null,
  endedAt: null,
  endsAt: null,
  onPlan: "price",
  grantable: true,
  endable: false,
};
const NOW = new Date("2026-11-29T10:00:00.000Z");
const REASON = "Pilot academy, agreed with sales on 28 Nov";

test("the page lists what runs, what Ops may grant and what ran before; nothing else", () => {
  const rows: AddOnRowInput[] = [
    off,
    { ...off, id: "white_label", grantable: false },
    { ...off, id: "payroll", grantable: false, active: true, source: "purchase" },
    { ...off, id: "email_sender", grantable: false, endedAt: "2026-10-01T00:00:00.000Z" },
  ];
  assert.deepEqual(
    visibleAddOns(rows).map((r) => r.id),
    ["own_domain", "payroll", "email_sender"],
  );
});

test("status: running, ending on a date, ended, never ran", () => {
  const running = {
    ...off,
    active: true,
    since: "2026-11-01T00:00:00.000Z",
    source: "operator" as const,
  };
  assert.deepEqual(addOnStatus(running), {
    kind: "running",
    since: "2026-11-01T00:00:00.000Z",
    endsAt: null,
  });
  assert.deepEqual(statusChip(addOnStatus(running)), {
    key: "ops.addOns.status.running",
    tone: "success",
  });
  const ending = { ...running, endsAt: "2026-12-31T00:00:00.000Z" };
  assert.deepEqual(statusChip(addOnStatus(ending)), {
    key: "ops.addOns.status.ending",
    tone: "warning",
  });
  const ended = { ...off, endedAt: "2026-10-01T00:00:00.000Z" };
  assert.deepEqual(addOnStatus(ended), { kind: "ended", endedAt: "2026-10-01T00:00:00.000Z" });
  assert.equal(statusChip(addOnStatus(ended)).key, "ops.addOns.status.ended");
  assert.deepEqual(addOnStatus(off), { kind: "off" });
  assert.equal(statusChip(addOnStatus(off)).key, "ops.addOns.status.off");
});

test("the source and plan words follow the server's answer, and say nothing without one", () => {
  assert.equal(sourceKey("purchase"), "ops.addOns.source.purchase");
  assert.equal(sourceKey("operator"), "ops.addOns.source.operator");
  assert.equal(sourceKey("contract"), "ops.addOns.source.contract");
  assert.equal(sourceKey("trial"), "ops.addOns.source.trial");
  assert.equal(sourceKey(null), null);
  assert.equal(onPlanKey("included"), "ops.addOns.onPlan.included");
  assert.equal(onPlanKey("not_sold"), "ops.addOns.onPlan.not_sold");
  assert.equal(onPlanKey(null), null);
});

test("a grant needs a reason within the platform's rule", () => {
  assert.equal(grantFormProblem("short"), "reason");
  assert.equal(grantFormProblem(REASON), null);
  assert.equal(grantFormProblem(REASON, { min: 60, max: 500 }), "reason");
});

test("an end date is tomorrow to a year ahead, and ends at the start of that day (UTC)", () => {
  assert.deepEqual(endDateBounds(NOW), { min: "2026-11-30", max: "2027-11-30" });
  assert.equal(endAtOf("now", "", NOW), null);
  assert.equal(endAtOf("date", "2026-12-31", NOW), "2026-12-31T00:00:00.000Z");
  assert.equal(endAtOf("date", "2026-11-29", NOW), undefined, "today has begun already");
  assert.equal(endAtOf("date", "2027-12-01", NOW), undefined, "more than a year ahead");
  assert.equal(endAtOf("date", "", NOW), undefined);
  assert.equal(endAtOf("date", "2026-02-30", NOW), undefined, "not a real day");
  assert.equal(endAtOf("date", "31/12/2026", NOW), undefined);
});

test("the end form checks the date first, then the reason", () => {
  assert.equal(endFormProblem({ choice: "date", date: "", reason: REASON }, NOW), "date");
  assert.equal(endFormProblem({ choice: "date", date: "2026-12-31", reason: "x" }, NOW), "reason");
  assert.equal(endFormProblem({ choice: "now", date: "", reason: REASON }, NOW), null);
  assert.equal(endFormProblem({ choice: "date", date: "2026-12-31", reason: REASON }, NOW), null);
});

test("the notice names what the call did, as the server answered it", () => {
  assert.equal(grantNoticeKey({ changed: true }), "ops.addOns.notice.granted");
  assert.equal(grantNoticeKey({ changed: false }), "ops.addOns.notice.grantUnchanged");
  assert.equal(
    endNoticeKey({ ended: true, addOn: { active: false, endsAt: null } }),
    "ops.addOns.notice.ended",
  );
  assert.equal(
    endNoticeKey({ ended: true, addOn: { active: true, endsAt: "2026-12-31T00:00:00.000Z" } }),
    "ops.addOns.notice.endScheduled",
  );
  assert.equal(
    endNoticeKey({ ended: false, addOn: { active: false, endsAt: null } }),
    "ops.addOns.notice.endUnchanged",
  );
});
