import assert from "node:assert/strict";
import { test } from "node:test";

import { enrolHeld, setEnrolHold } from "../enrol-hold.ts";

test("the floor set-up holds the gate until it releases it (ACA-2764)", () => {
  assert.equal(enrolHeld(), false);
  setEnrolHold(true);
  assert.equal(enrolHeld(), true);
  setEnrolHold(true);
  assert.equal(enrolHeld(), true);
  setEnrolHold(false);
  assert.equal(enrolHeld(), false);
});
