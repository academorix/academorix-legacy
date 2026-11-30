import assert from "node:assert/strict";
import { test } from "node:test";

import { confirmCodeReady, gatePlan } from "../confirm.function.ts";

test("an account with a passkey or an authenticator is asked to confirm, never to set up", () => {
  assert.deepEqual(gatePlan({ passkeys: 1, totp: false }), {
    kind: "confirm",
    passkey: true,
    totp: false,
  });
  assert.deepEqual(gatePlan({ passkeys: 0, totp: true }), {
    kind: "confirm",
    passkey: false,
    totp: true,
  });
  assert.deepEqual(gatePlan({ passkeys: 2, totp: true }), {
    kind: "confirm",
    passkey: true,
    totp: true,
  });
});

test("set-up is offered only when the account has no factor", () => {
  assert.deepEqual(gatePlan({ passkeys: 0, totp: false }), { kind: "enrol" });
});

test("a code is ready when it has the right shape", () => {
  assert.equal(confirmCodeReady("totp", "123456"), true);
  assert.equal(confirmCodeReady("totp", "12345"), false);
  assert.equal(confirmCodeReady("backup", "abcd-efgh"), true);
  assert.equal(confirmCodeReady("backup", "abc"), false);
});
