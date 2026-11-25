import assert from "node:assert/strict";
import test from "node:test";

import {
  cleanCode,
  codeProblem,
  confirmRefusal,
  problemKey,
  refusalKey,
  STEP_UP_CODE_MAX,
} from "./confirm-its-you-model.ts";

test("codes are checked after trimming", () => {
  assert.equal(cleanCode("  123456 "), "123456");
  assert.equal(codeProblem("   "), "empty");
  assert.equal(codeProblem("123456"), null);
  assert.equal(codeProblem("a".repeat(STEP_UP_CODE_MAX)), null);
  assert.equal(codeProblem("a".repeat(STEP_UP_CODE_MAX + 1)), "too_long");
});

test("stable codes map to a refusal and a key", () => {
  assert.equal(confirmRefusal("identity_step_up_no_factor"), "no_factor");
  assert.equal(confirmRefusal("identity_step_up_bad_code"), "bad_code");
  assert.equal(confirmRefusal("identity_sign_in_again_to_confirm"), "sign_in_again");
  assert.equal(confirmRefusal("rate_limited"), "rate_limited");
  assert.equal(confirmRefusal(undefined), "other");
  assert.equal(refusalKey("bad_code"), "console.security.confirm.badCode");
  assert.equal(problemKey("empty"), "console.security.confirm.empty");
});
