#!/usr/bin/env node
/* The athlete edit form sends only what it changed, so a stale form can't revert other fields. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { athleteEditPatch } from "../../src/components/dashboard/athletes/edit-patch.ts";

const base = {
  firstName: "Tariq",
  lastName: "Nasser",
  dateOfBirth: "2017-03-02",
  gender: "male",
  medicalNotes: "Carries an inhaler",
};
const form = (over = {}) => ({ ...base, medicalNotes: base.medicalNotes ?? "", ...over });

test("an untouched form sends nothing", () => {
  assert.deepEqual(athleteEditPatch(base, form()), {});
});

test("a renamed athlete sends the name only: the medical note is not in the patch", () => {
  const patch = athleteEditPatch(base, form({ firstName: " Tarek " }));
  assert.deepEqual(patch, { firstName: "Tarek" });
  assert.equal("medicalNotes" in patch, false);
});

test("a changed or cleared medical note is sent; whitespace alone is not a change", () => {
  assert.deepEqual(athleteEditPatch(base, form({ medicalNotes: "Nut allergy" })), {
    medicalNotes: "Nut allergy",
  });
  assert.deepEqual(athleteEditPatch(base, form({ medicalNotes: "  " })), { medicalNotes: null });
  assert.deepEqual(athleteEditPatch(base, form({ medicalNotes: " Carries an inhaler " })), {});
  assert.deepEqual(
    athleteEditPatch({ ...base, medicalNotes: null }, form({ medicalNotes: "" })),
    {},
  );
});

test("date of birth and gender are sent when they differ", () => {
  assert.deepEqual(athleteEditPatch(base, form({ dateOfBirth: "2016-03-02", gender: "female" })), {
    dateOfBirth: "2016-03-02",
    gender: "female",
  });
});
