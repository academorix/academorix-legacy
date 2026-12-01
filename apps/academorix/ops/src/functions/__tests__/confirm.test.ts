import assert from "node:assert/strict";
import { test } from "node:test";

import { confirmCodeReady, gatePlan } from "../confirm.function.ts";

test("an account with a passkey or an authenticator is asked to confirm, never to set up", () => {
  assert.deepEqual(gatePlan({ passkeys: 1, totp: false }), {
    kind: "confirm",
    passkey: true,
    totp: false,
    backup: false,
  });
  assert.deepEqual(gatePlan({ passkeys: 0, totp: true }), {
    kind: "confirm",
    passkey: false,
    totp: true,
    backup: false,
  });
  assert.deepEqual(gatePlan({ passkeys: 2, totp: true, backupCodesRemaining: 4 }), {
    kind: "confirm",
    passkey: true,
    totp: true,
    backup: true,
  });
});

test("backup codes are offered only when the account has unused ones, beside a factor (ACA-2707)", () => {
  // The owner's account on 28 Nov: one passkey, nothing else. No code way at all.
  assert.deepEqual(gatePlan({ passkeys: 1, totp: false, backupCodesRemaining: null }), {
    kind: "confirm",
    passkey: true,
    totp: false,
    backup: false,
  });
  assert.deepEqual(gatePlan({ passkeys: 1, totp: false, backupCodesRemaining: 0 }), {
    kind: "confirm",
    passkey: true,
    totp: false,
    backup: false,
  });
  // A passkey with codes: the backup code is the other way.
  assert.deepEqual(gatePlan({ passkeys: 1, totp: false, backupCodesRemaining: 10 }), {
    kind: "confirm",
    passkey: true,
    totp: false,
    backup: true,
  });
  // Codes never stand alone.
  assert.deepEqual(gatePlan({ passkeys: 0, totp: false, backupCodesRemaining: 10 }), {
    kind: "enrol",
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
