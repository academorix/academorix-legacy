import assert from "node:assert/strict";
import { test } from "node:test";

import { VISIT_RULES_LIMITS, type VisitRules } from "@academorix/oversight-api";

import {
  changedFields,
  choicesOf,
  draftOf,
  numberProblems,
  RULE_NUMBERS,
  saveInputOf,
  wholeNumber,
} from "../visit-rules.function.ts";

const rules: VisitRules = {
  revision: "rev-3",
  deviceProof: "device",
  presenceLock: "off",
  placeMarginMeters: 150,
  attemptsBeforeNotice: 3,
  reviewSamplePct: 10,
  mysteryRevealDays: 14,
  maxVisitsPerInspectorInARow: 2,
  reportDays: 10,
  licenceCodeValidMinutes: 30,
  mysteryExtensionMaxMinutes: 120,
  foreignUnsentMaxDays: 14,
  immediateMeasureHours: 4,
  immediateMeasureSecondPersonHours: 24,
  supervisorCodeMinutes: 15,
  codeAttempts: 5,
  pressWindowHours: 24,
  presenceChallengeMinutes: 5,
  deviceBindingMinutes: 10,
  mysteryChecklistMinutes: 30,
  timeAccountingMonths: 12,
  canEdit: true,
};

test("the form starts from what the server holds and holds a number as typed", () => {
  const draft = draftOf(rules);
  assert.equal(draft.presenceLock, "off");
  assert.equal(draft.numbers.placeMarginMeters, "150");
  assert.deepEqual(Object.keys(draft.numbers).sort(), [...RULE_NUMBERS].sort());
  assert.deepEqual(changedFields(rules, draft), []);
  assert.equal(saveInputOf(rules, draft), null);
});

test("a whole number is Latin digits only", () => {
  assert.equal(wholeNumber("150"), 150);
  assert.equal(wholeNumber(" 7 "), 7);
  assert.equal(wholeNumber("1.5"), null);
  assert.equal(wholeNumber(""), null);
  assert.equal(wholeNumber("-3"), null);
  assert.equal(wholeNumber("١٥٠"), null);
});

test("a number outside the contract's range, or not a whole number, is marked", () => {
  const draft = draftOf(rules);
  assert.deepEqual(numberProblems(draft), []);
  const bad = {
    ...draft,
    numbers: {
      ...draft.numbers,
      placeMarginMeters: String(VISIT_RULES_LIMITS.placeMarginMeters.min - 1),
      reviewSamplePct: String(VISIT_RULES_LIMITS.reviewSamplePct.max + 1),
      reportDays: "ten",
    },
  };
  assert.deepEqual(numberProblems(bad).sort(), [
    "placeMarginMeters",
    "reportDays",
    "reviewSamplePct",
  ]);
  // The ends are inside the range.
  const ends = {
    ...draft,
    numbers: { ...draft.numbers, reviewSamplePct: "0", placeMarginMeters: "1000" },
  };
  assert.deepEqual(numberProblems(ends), []);
});

test("only what changed is sent, with the revision the form was read at", () => {
  const draft = { ...draftOf(rules), presenceLock: "on" as const };
  draft.numbers = { ...draft.numbers, placeMarginMeters: "200" };
  assert.deepEqual(changedFields(rules, draft).sort(), ["placeMarginMeters", "presenceLock"]);
  assert.deepEqual(saveInputOf(rules, draft), {
    revision: "rev-3",
    presenceLock: "on",
    placeMarginMeters: 200,
  });
});

test("a change put back is no change", () => {
  const draft = draftOf(rules);
  draft.numbers = { ...draft.numbers, reportDays: "20" };
  assert.deepEqual(changedFields(rules, draft), ["reportDays"]);
  draft.numbers = { ...draft.numbers, reportDays: "10" };
  assert.deepEqual(changedFields(rules, draft), []);
});

test("a picker offers the usual choices inside the range and always the current value", () => {
  assert.deepEqual(choicesOf("placeMarginMeters", 150), [50, 100, 150, 200, 300]);
  // A value the authority set that is not usual stays in the list, in order.
  assert.deepEqual(choicesOf("placeMarginMeters", 175), [50, 100, 150, 175, 200, 300]);
  // A usual choice outside the range is not offered.
  for (const f of RULE_NUMBERS)
    for (const v of choicesOf(f, VISIT_RULES_LIMITS[f].min))
      assert.ok(v >= VISIT_RULES_LIMITS[f].min && v <= VISIT_RULES_LIMITS[f].max);
});
