import assert from "node:assert/strict";
import { test } from "node:test";

import { accessOf, securityLink, sessionEnd } from "./access.ts";
import {
  afterSignIn,
  classify,
  cleanCode,
  codeComplete,
  otherFactor,
  resetLinkExpired,
  validEmail,
  CODE_INPUT_PATTERN,
} from "./sign-in.ts";

test("an email must look like one before the password step", () => {
  assert.equal(validEmail(" op@figentra.com "), true);
  assert.equal(validEmail("op@figentra"), false);
  assert.equal(validEmail(""), false);
});

test("a password answer leads to the session, a second factor, or a failure", () => {
  assert.deepEqual(afterSignIn({ status: "signed_in" }), { kind: "signed_in" });
  assert.deepEqual(
    afterSignIn({ status: "two_factor_required", factors: ["totp", "otp", "backup_code"] }),
    { kind: "second_factor", step: "code" },
  );
  assert.deepEqual(afterSignIn({ status: "two_factor_required", factors: ["backup_code"] }), {
    kind: "second_factor",
    step: "backup",
  });
  assert.deepEqual(afterSignIn({ status: "redirect" }), { kind: "failed" });
});

test("codes are cleaned per factor and checked for completeness", () => {
  assert.equal(cleanCode("code", "12a3 456789"), "123456");
  // Arabic-Indic digits from an Arabic keyboard become the code's digits.
  assert.equal(cleanCode("code", "١٢٣ ٤٥٦"), "123456");
  // Persian and full-width digits too (SI35).
  assert.equal(cleanCode("code", "۱۲۳۴۵۶"), "123456");
  assert.equal(cleanCode("code", "１２３４５６"), "123456");
  assert.equal(cleanCode("code", "1٢۳４5٦"), "123456");
  // The field lets them through, so they reach the normaliser before any check.
  const field = new RegExp(CODE_INPUT_PATTERN);
  for (const typed of ["١٢٣", "۱۲۳", "１２３", "123"]) assert.ok(field.test(typed), typed);
  assert.ok(!field.test("12a"));
  assert.equal(cleanCode("backup", "  abcd-efgh "), "abcd-efgh");
  assert.equal(codeComplete("code", "12345"), false);
  assert.equal(codeComplete("code", "123456"), true);
  assert.equal(codeComplete("backup", "abc"), false);
  assert.equal(otherFactor("code"), "backup");
  assert.equal(otherFactor("backup"), "code");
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

test("a spent or expired reset link is recognised", () => {
  assert.equal(resetLinkExpired({ name: "IdentityError", code: "link_expired" }), true);
  assert.equal(
    resetLinkExpired({ code: "invalid_argument", message: "Token is invalid or has expired" }),
    true,
  );
  assert.equal(resetLinkExpired({ code: "resource_exhausted" }), false);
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
  assert.equal(securityLink("ops.academorix.com"), "https://console.academorix.com/me/security");
  assert.equal(securityLink("example.org"), null);
});

test("a vanished session is 'expired' unless the person signed out", () => {
  assert.equal(sessionEnd({ wasSignedIn: true, signedOutByUser: false }), "expired");
  assert.equal(sessionEnd({ wasSignedIn: true, signedOutByUser: true }), "signed_out");
  assert.equal(sessionEnd({ wasSignedIn: false, signedOutByUser: false }), null);
});
