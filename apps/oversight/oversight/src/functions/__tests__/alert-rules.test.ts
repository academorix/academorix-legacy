import assert from "node:assert/strict";
import { test } from "node:test";

import type { AlertRuleRow } from "@academorix/oversight-api";

import {
  audienceInOrder,
  canSave,
  draftOf,
  isChanged,
  lockOf,
  previewInput,
  thresholdProblem,
} from "../alert-rules.function.ts";

const rule = (over: Partial<AlertRuleRow> = {}): AlertRuleRow =>
  ({
    signal: "licence_expiring",
    ruleId: "licence_expiring",
    revision: "r1",
    enabled: true,
    threshold: { unit: "days", value: 30, min: 7, max: 90, step: 1, default: 30 },
    audience: ["head_of_licensing", "chairman"],
    levels: ["warning"],
    cadence: "nightly",
    open: 0,
    ...over,
  }) as AlertRuleRow;

const pct = { unit: "pct", value: 70, min: 50, max: 90, step: 5, default: 70 } as const;

test("a draft starts as the rule and is unchanged", () => {
  const r = rule();
  assert.equal(isChanged(r, draftOf(r)), false);
});

test("a changed switch, threshold or audience is a change; the audience's order is not", () => {
  const r = rule();
  assert.equal(isChanged(r, { ...draftOf(r), enabled: false }), true);
  assert.equal(isChanged(r, { ...draftOf(r), threshold: 45 }), true);
  assert.equal(isChanged(r, { ...draftOf(r), audience: ["chairman", "head_of_licensing"] }), false);
  assert.equal(isChanged(r, { ...draftOf(r), audience: ["chairman"] }), true);
});

test("a rule with no threshold ignores the threshold of its draft", () => {
  const r = rule({ threshold: undefined });
  assert.equal(draftOf(r).threshold, null);
  assert.equal(isChanged(r, draftOf(r)), false);
});

test("the threshold is checked against the range and the step counted from the minimum", () => {
  assert.equal(thresholdProblem(pct, null), "missing");
  assert.equal(thresholdProblem(pct, 45), "range");
  assert.equal(thresholdProblem(pct, 95), "range");
  assert.equal(thresholdProblem(pct, 72), "step");
  assert.equal(thresholdProblem(pct, 75), null);
  assert.equal(thresholdProblem(pct, 50), null);
  assert.equal(thresholdProblem({ ...pct, step: 0.1, min: 0, max: 1, value: 0.5 }, 0.3), null);
});

test("the options' order decides the audience's order", () => {
  assert.deepEqual(audienceInOrder(["chairman", "inspector", "analyst"], ["analyst", "chairman"]), [
    "chairman",
    "analyst",
  ]);
});

test("a preview is asked for only for a valid value that is not the one in force", () => {
  const r = rule();
  assert.deepEqual(previewInput(r, 45, true), { ruleId: "licence_expiring", threshold: 45 });
  assert.equal(previewInput(r, 30, true), null);
  assert.equal(previewInput(r, 3, true), null);
  assert.equal(previewInput(r, null, true), null);
  assert.equal(previewInput(r, 45, false), null);
  assert.equal(previewInput(rule({ threshold: undefined }), 45, true), null);
});

test("save needs a change, a valid threshold and someone to receive an alert that is on", () => {
  const r = rule();
  assert.equal(canSave(r, draftOf(r)), false);
  assert.equal(canSave(r, { ...draftOf(r), threshold: 45 }), true);
  assert.equal(canSave(r, { ...draftOf(r), threshold: 1000 }), false);
  assert.equal(canSave(r, { ...draftOf(r), audience: [] }), false);
  // Off with nobody is allowed: nothing is raised.
  assert.equal(canSave(r, { ...draftOf(r), enabled: false, audience: [] }), true);
});

test("the locks are the server's", () => {
  assert.deepEqual(lockOf(rule()), { statutory: false, audience: false });
  assert.deepEqual(lockOf(rule({ locked: { statutory: true, audience: true } })), {
    statutory: true,
    audience: true,
  });
});
