import assert from "node:assert/strict";
import { test } from "node:test";

import { moreOffer } from "../floor.ts";

test("the operator floor offers what is missing (ACA-2764)", () => {
  // One passkey: the app, or another passkey (on a security key or another device).
  assert.deepEqual(moreOffer({ passkeys: 1, totp: false, codes: 10 }), {
    totp: true,
    passkey: true,
    codes: false,
  });
  // The app only: a passkey.
  assert.deepEqual(moreOffer({ passkeys: 0, totp: true, codes: 10 }), {
    totp: false,
    passkey: true,
    codes: false,
  });
  // Two factors, no code left: new codes only.
  assert.deepEqual(moreOffer({ passkeys: 1, totp: true, codes: 0 }), {
    totp: false,
    passkey: false,
    codes: true,
  });
  assert.deepEqual(moreOffer({ passkeys: 2, totp: false, codes: 0 }), {
    totp: false,
    passkey: false,
    codes: true,
  });
  // Complete: nothing to offer (the server is about to open Ops).
  assert.deepEqual(moreOffer({ passkeys: 2, totp: true, codes: 3 }), {
    totp: false,
    passkey: false,
    codes: false,
  });
});
