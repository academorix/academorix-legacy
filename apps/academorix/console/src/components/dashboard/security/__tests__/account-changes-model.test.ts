import assert from "node:assert/strict";
import test from "node:test";

import {
  historyMethodKey,
  historyOutcome,
  historyPlace,
  passwordErrorField,
} from "../account-changes-model";

/* ACA-2771: the pure parts of the password card and the personal sign-in history. */

test("a wrong or missing current password goes on the current field", () => {
  assert.deepEqual(passwordErrorField("identity_wrong_password"), {
    field: "current",
    key: "error.code.identity_wrong_password",
  });
  assert.equal(passwordErrorField("identity_current_password_required")?.field, "current");
});

test("every rule refusal goes on the new field, with its own key", () => {
  for (const code of [
    "identity_new_password_required",
    "identity_password_too_short",
    "identity_password_too_long",
    "identity_password_too_common",
    "identity_password_breached",
  ])
    assert.deepEqual(passwordErrorField(code), { field: "new", key: `error.code.${code}` });
});

test("anything else is left to the caller (a toast)", () => {
  assert.equal(passwordErrorField("step_up_required"), null);
  assert.equal(passwordErrorField("rate_limited"), null);
  assert.equal(passwordErrorField(null), null);
});

test("a country is named in the reader's language, and nothing for an unknown one", () => {
  assert.equal(historyPlace("AE", "en"), "United Arab Emirates");
  assert.notEqual(historyPlace("AE", "ar"), "United Arab Emirates");
  assert.equal(historyPlace(null, "en"), null);
  assert.equal(historyPlace("XX1", "en"), null);
  assert.equal(historyPlace("ae", "en"), null);
});

test("every method word has a key, and `other` for none or an unknown one", () => {
  assert.equal(historyMethodKey("passkey"), "auth.security.history.method.passkey");
  assert.equal(historyMethodKey("uae_pass"), "auth.security.history.method.uae_pass");
  assert.equal(historyMethodKey(null), "auth.security.history.method.other");
  assert.equal(historyMethodKey("telepathy"), "auth.security.history.method.other");
});

test("a chip only for a refused try: warning for a wrong password, danger for the pause", () => {
  assert.equal(historyOutcome("succeeded"), null);
  assert.equal(historyOutcome(undefined), null);
  assert.equal(historyOutcome("password_failed")?.tone, "warning");
  assert.equal(historyOutcome("locked")?.tone, "danger");
});
