import assert from "node:assert/strict";
import test from "node:test";

import { confirmFactorsOf } from "./confirm-its-you-model.ts";

test("nothing is offered before the server answered", () => {
  assert.equal(confirmFactorsOf(null, true), null);
  assert.equal(confirmFactorsOf(undefined, false), null);
});

test("every way the account has, and only those", () => {
  assert.deepEqual(confirmFactorsOf({ passkeys: 2, totp: true, backupCodesRemaining: 7 }, true), {
    passkey: true,
    totp: true,
    backup: true,
    passkeyUsable: true,
    emailCode: false,
  });
  assert.deepEqual(confirmFactorsOf({ passkeys: 1, totp: false, backupCodesRemaining: 0 }, false), {
    passkey: true,
    totp: false,
    backup: false,
    passkeyUsable: false,
    emailCode: false,
  });
});

test("the emailed code only for an account with neither a passkey nor an app", () => {
  assert.equal(confirmFactorsOf({ passkeys: 0, totp: false }, true)?.emailCode, true);
  assert.equal(confirmFactorsOf({ passkeys: 0, totp: null }, true)?.emailCode, true);
  assert.equal(confirmFactorsOf({ passkeys: 0, totp: true }, true)?.emailCode, false);
  assert.equal(confirmFactorsOf({ passkeys: 1, totp: false }, true)?.emailCode, false);
  // Backup codes never stand alone: a member with codes but no factor confirms by email.
  assert.deepEqual(confirmFactorsOf({ passkeys: 0, totp: false, backupCodesRemaining: 3 }, true), {
    passkey: false,
    totp: false,
    backup: false,
    passkeyUsable: true,
    emailCode: true,
  });
});
