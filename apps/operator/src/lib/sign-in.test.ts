import assert from "node:assert/strict";
import { test } from "node:test";

import { accessOf, securityLink, sessionEnd } from "./access.ts";
import {
  afterSignIn,
  classify,
  cleanCode,
  codeComplete,
  resendWait,
  validEmail,
} from "./sign-in.ts";

test("an email must look like one before the password step", () => {
  assert.equal(validEmail(" op@figentra.com "), true);
  assert.equal(validEmail("op@figentra"), false);
  assert.equal(validEmail(""), false);
});

test("a passkey answer leads to the session or nothing usable", () => {
  assert.equal(afterSignIn({ status: "signed_in" }), "signed_in");
  assert.equal(afterSignIn({ status: "two_factor_required" }), "failed");
  assert.equal(afterSignIn({ status: "redirect" }), "failed");
});

test("the emailed code is six digits, whatever digits were typed", () => {
  assert.equal(cleanCode("code", "12a3 456789"), "123456");
  assert.equal(cleanCode("code", "\u0661\u0662\u0663\u0664\u0665\u0666"), "123456");
  assert.equal(codeComplete("code", "12345"), false);
  assert.equal(codeComplete("code", "123456"), true);
  assert.equal(cleanCode("backup", "  abcd-efgh "), "abcd-efgh");
  assert.equal(codeComplete("backup", "abc"), false);
});

test("the resend wait follows the server's cooldown", () => {
  assert.equal(resendWait(45), 45);
  assert.equal(resendWait(12.2), 13);
  assert.equal(resendWait(undefined), 45);
  assert.equal(resendWait(99999), 300);
});

test("errors map to a problem line; unknown ones keep the server's words", () => {
  assert.equal(
    classify({ name: "IdentityError", code: "invalid_credentials" }).problem,
    "credentials",
  );
  assert.equal(classify({ name: "IdentityError", code: "invalid_code" }).problem, "invalid_code");
  assert.equal(classify({ code: "resource_exhausted" }).problem, "rate_limited");
  assert.equal(classify(new TypeError("Failed to fetch")).problem, "network");
  assert.equal(classify({ name: "IdentityError", code: "cancelled" }).problem, "cancelled");
  const other = classify({ code: "internal", message: "Database is busy" });
  assert.equal(other.problem, "generic");
  assert.equal(other.detail, "Database is busy");
  assert.equal(classify("nope").detail, null);
});

test("access follows the server's answer: roster first, then the second factor", () => {
  assert.equal(accessOf(undefined), "not_operator");
  assert.equal(accessOf({ operator: false, operatorFactor: false }), "not_operator");
  assert.equal(accessOf({ operator: true, operatorFactor: false }), "factor_required");
  assert.equal(accessOf({ operator: true, operatorFactor: true }), "ready");
  // The operator session policy: idle = locked (prove the factor), expired = sign in again.
  const at = (state: string) => ({
    operator: true,
    operatorFactor: true,
    operatorSession: { state },
  });
  assert.equal(accessOf(at("active")), "ready");
  assert.equal(accessOf(at("idle")), "locked");
  assert.equal(accessOf(at("expired")), "expired");
  assert.equal(accessOf(at("something-new")), "expired");
  assert.equal(accessOf({ operator: true, operatorFactor: true, operatorSession: null }), "ready");
  // The factor comes first: without one there is nothing to unlock.
  assert.equal(
    accessOf({ operator: true, operatorFactor: false, operatorSession: { state: "idle" } }),
    "factor_required",
  );
  // Inside a support session the operator console stays shut.
  assert.equal(
    accessOf({ operator: true, operatorFactor: true, actingFor: { id: "x" } }),
    "not_operator",
  );
});

test("the security link follows the host and is absent on an unknown one", () => {
  assert.equal(securityLink("ops.academorix.com"), "https://app.academorix.com/me/security");
  assert.equal(securityLink("example.org"), null);
});

test("a vanished session is 'expired' unless the person signed out", () => {
  assert.equal(sessionEnd({ wasSignedIn: true, signedOutByUser: false }), "expired");
  assert.equal(sessionEnd({ wasSignedIn: true, signedOutByUser: true }), "signed_out");
  assert.equal(sessionEnd({ wasSignedIn: false, signedOutByUser: false }), null);
});
