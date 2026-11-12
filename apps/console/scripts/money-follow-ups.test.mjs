/* The money follow-ups' pure rules: plain refusals, onboarding settings, refund destinations. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { entityMissing, moneyErrorCode } from "../src/components/platform/errors.ts";
import { paymentMethodsSetting } from "../src/components/onboarding/fees-model.ts";
import { refundDestinationOptions } from "../src/components/dashboard/commerce/refund-destinations.ts";

test("a stable money code is read from the service's details; anything else is null", () => {
  assert.equal(
    moneyErrorCode({ extra: { code: "invoicing_entity_incomplete", missing: ["address"] } }),
    "invoicing_entity_incomplete",
  );
  assert.equal(
    moneyErrorCode({ extra: { code: "refund_destination_exceeds_paid" } }),
    "refund_destination_exceeds_paid",
  );
  assert.equal(moneyErrorCode({ extra: { code: "something_else" } }), null);
  assert.equal(moneyErrorCode({ extra: null }), null);
  assert.equal(moneyErrorCode(new Error("x")), null);
  assert.equal(moneyErrorCode(null), null);
});

test("what an incomplete entity misses becomes stable ids, in the server's order", () => {
  assert.deepEqual(
    entityMissing({
      extra: {
        code: "invoicing_entity_incomplete",
        missing: ["legal name", "address", "a valid tax number for its country"],
      },
    }),
    ["legalName", "address", "taxNumber"],
  );
  assert.deepEqual(entityMissing({ extra: { code: "invoicing_entity_incomplete" } }), []);
});

test("onboarding writes payments.methods with the registry's ids", () => {
  assert.deepEqual(
    paymentMethodsSetting(["card", "apple_pay", "bank_transfer", "cash"], false).sort(),
    ["applePay", "bankTransfer", "card", "cash", "payLink", "terminal", "wallet"],
  );
  // Cards off: no pay link either.
  assert.deepEqual(paymentMethodsSetting(["cash"], false).sort(), ["cash", "terminal", "wallet"]);
});

test("collect offline is cash and bank transfer, whatever else was ticked", () => {
  assert.deepEqual(paymentMethodsSetting(["card", "apple_pay"], true).sort(), [
    "bankTransfer",
    "cash",
    "terminal",
    "wallet",
  ]);
});

test("refund destinations follow how the order was paid", () => {
  assert.deepEqual(refundDestinationOptions(null, null), ["original", "wallet"]);
  assert.deepEqual(refundDestinationOptions(10_500, 0), ["original", "card", "wallet"]);
  // A desk-paid invoice: no card refund; the desk channels are paid out by hand.
  assert.deepEqual(refundDestinationOptions(0, 10_500), [
    "original",
    "cash",
    "bank_transfer",
    "card_terminal",
    "wallet",
  ]);
});
