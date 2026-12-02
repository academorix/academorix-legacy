#!/usr/bin/env node
/* Auth forms: server errors land on the field they are about, as catalog keys (field-errors.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";

import { authErrors } from "../../src/components/auth/field-errors.ts";

const api = (code, message = "", details = []) =>
  Object.assign(new Error(message), { code, details });
const idErr = (code) => Object.assign(new Error(code), { name: "IdentityError", code });

test("identity codes: wrong credentials on the password field, codes on the OTP field", () => {
  assert.deepEqual(authErrors(idErr("invalid_credentials"), "signIn"), {
    fields: { password: "auth.signIn.error.credentials" },
    form: null,
  });
  assert.deepEqual(authErrors(idErr("invalid_code"), "otp").fields, {
    code: "auth.twoFactor.invalid",
  });
  assert.deepEqual(authErrors(idErr("rate_limited"), "otp").fields, {
    code: "auth.twoFactor.rateLimited",
  });
  assert.equal(authErrors(idErr("rate_limited"), "signIn").form, "auth.field.rateLimited");
  assert.deepEqual(authErrors(idErr("cancelled"), "signIn"), { fields: {}, form: null });
  assert.equal(authErrors(idErr("link_expired"), "signIn").expired, true);
});

test("ApiError details map onto fields with translated keys, never the server's text", () => {
  const r = authErrors(
    api("invalid_argument", "x", [
      { field: "password", message: "This password appeared in a data breach" },
      { field: "email", message: "email must be valid" },
    ]),
    "signUp",
  );
  assert.deepEqual(r, {
    fields: { password: "auth.password.breached", email: "auth.field.email.invalid" },
    form: null,
  });
  assert.deepEqual(
    authErrors(
      api("invalid_argument", "x", [
        { field: "newPassword", message: "Use at least 12 characters" },
      ]),
      "reset",
    ).fields,
    { password: "auth.field.password.length" },
  );
});

test("codes without details: password reasons, expired links, rate limits, invites", () => {
  assert.deepEqual(
    authErrors(api("invalid_argument", "This password is too common"), "reset").fields,
    {
      password: "auth.password.common",
    },
  );
  const expired = authErrors(api("invalid_argument", "Token is invalid or has expired"), "reset");
  assert.equal(expired.expired, true);
  assert.equal(authErrors(api("resource_exhausted"), "forgot").form, "auth.field.rateLimited");
  assert.deepEqual(authErrors(api("not_found", "invite not found"), "invite").fields, {
    invite: "auth.field.invite.invalid",
  });
  assert.deepEqual(authErrors(api("failed_precondition", "Verify your email"), "invite").fields, {
    invite: "auth.field.invite.verifyFirst",
  });
  assert.deepEqual(authErrors(api("invalid_argument", "email is not valid"), "forgot").fields, {
    email: "auth.field.email.invalid",
  });
});

test("network failures and the unknown stay form-level", () => {
  assert.equal(authErrors(new TypeError("Failed to fetch"), "signIn").form, "auth.error.network");
  assert.equal(authErrors(idErr("network"), "otp").form, "auth.error.network");
  assert.equal(authErrors(api("internal"), "signUp").form, "auth.signIn.error.generic");
});

test("a member of an organization that requires single sign-on: no password to set", () => {
  const sso = api("failed_precondition", "Your organisation signs you in with SSO");
  assert.deepEqual(authErrors(sso, "reset"), { fields: {}, form: "auth.password.orgSso" });
  // Never read as a weak password or an expired link.
  assert.equal(authErrors(sso, "reset").fields.password, undefined);
  assert.equal(authErrors(sso, "reset").expired, undefined);
});
