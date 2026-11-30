import assert from "node:assert/strict";
import { test } from "node:test";

import { stripeGate } from "../../src/components/onboarding/stripe-gate.ts";

test("no passkey and no two-step: enrol first, refused or not", () => {
  assert.equal(stripeGate({ passkeys: 0, totp: false, refused: false }), "enrol");
  assert.equal(stripeGate({ passkeys: 0, totp: false, refused: true }), "enrol");
});

test("a passkey or two-step and no refusal: ready", () => {
  assert.equal(stripeGate({ passkeys: 1, totp: false, refused: false }), "ready");
  assert.equal(stripeGate({ passkeys: 0, totp: true, refused: false }), "ready");
});

test("a factor but the server still refused: prove first", () => {
  assert.equal(stripeGate({ passkeys: 2, totp: false, refused: true }), "prove");
  assert.equal(stripeGate({ passkeys: 0, totp: true, refused: true }), "prove");
});
