import assert from "node:assert/strict";
import test from "node:test";

import { confirmFactorsOf } from "../confirm-its-you-model.ts";

test("nothing is offered before the server answered", () => {
  assert.equal(confirmFactorsOf(null, true), null);
  assert.equal(confirmFactorsOf(undefined, false), null);
});

test("every way the account has, and only those", () => {
  assert.deepEqual(
    confirmFactorsOf({ passkeys: 2, totp: true, backupCodesRemaining: 7, emailCode: false }, true),
    {
      passkey: true,
      totp: true,
      backupCodes: true,
      passkeyUsable: true,
      emailCode: false,
    },
  );
  assert.deepEqual(confirmFactorsOf({ passkeys: 1, totp: false, backupCodesRemaining: 0 }, false), {
    passkey: true,
    totp: false,
    backupCodes: false,
    passkeyUsable: false,
    emailCode: false,
  });
});

test("the emailed code only on the server's step-up answer (CTO ruling 30 Nov)", () => {
  // The server says yes for an account with neither factor.
  assert.equal(
    confirmFactorsOf({ passkeys: 0, totp: false, emailCode: true }, true)?.emailCode,
    true,
  );
  // A step-up with the flag off: the server says no to an enrolled member, so nothing is listed.
  assert.equal(
    confirmFactorsOf({ passkeys: 0, totp: true, emailCode: false }, true)?.emailCode,
    false,
  );
  assert.equal(
    confirmFactorsOf({ passkeys: 1, totp: false, emailCode: false }, true)?.emailCode,
    false,
  );
  // An older server that says nothing reads as no; the page never works it out itself.
  assert.equal(confirmFactorsOf({ passkeys: 0, totp: false }, true)?.emailCode, false);
  // Backup codes never stand alone: a member with codes but no factor confirms by email.
  assert.deepEqual(
    confirmFactorsOf({ passkeys: 0, totp: false, backupCodesRemaining: 3, emailCode: true }, true),
    {
      passkey: false,
      totp: false,
      backupCodes: false,
      passkeyUsable: true,
      emailCode: true,
    },
  );
});
