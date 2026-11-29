import assert from "node:assert/strict";
import test from "node:test";

import {
  cleanCode,
  codeProblem,
  confirmRefusal,
  needsFactor,
  problemKey,
  refusalKey,
  STEP_UP_CODE_MAX,
} from "../confirm-its-you-model.ts";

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

test("a passkey change refused for want of a proved factor opens Confirm it's you (ACA-2437)", () => {
  const idErr = (code: string, detail?: string) =>
    Object.assign(new Error("x"), { name: "IdentityError", code, detail });
  assert.equal(needsFactor(idErr("second_factor_required")), true);
  assert.equal(needsFactor(idErr("unknown", "SECOND_FACTOR_REQUIRED")), true);
  assert.equal(needsFactor(idErr("cancelled", "AUTH_CANCELLED")), false);
  assert.equal(needsFactor(idErr("unauthenticated")), false);
  assert.equal(needsFactor(new Error("second_factor_required")), false);
  assert.equal(needsFactor(null), false);
});
