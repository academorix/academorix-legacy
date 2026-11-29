import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { refundConfirmBodyKey, refundConfirmRoute } from "../refund-confirm-model";

describe("refund confirm sentence", () => {
  it("follows the chosen route", () => {
    assert.equal(refundConfirmRoute("card"), "provider");
    assert.equal(refundConfirmRoute("cash"), "manual");
    assert.equal(refundConfirmRoute("bank_transfer"), "manual");
    assert.equal(refundConfirmRoute("card_terminal"), "manual");
    assert.equal(refundConfirmRoute("wallet"), "wallet");
  });
  it("the way it was paid is unknown until the server answers", () => {
    assert.equal(refundConfirmRoute("original"), "unknown");
    assert.equal(refundConfirmRoute(null), "unknown");
  });
  it("approval wins over the route", () => {
    assert.equal(refundConfirmBodyKey("second", "cash"), "console.money.r118.confirm.bodySecond");
    assert.equal(refundConfirmBodyKey("direct", "cash"), "console.money.r118.confirm.bodyManual");
    assert.equal(
      refundConfirmBodyKey("unknown", "original"),
      "console.money.r118.confirm.bodyUnknown",
    );
  });
  it("an unknown approval step reads neutral whatever the destination (N3)", () => {
    for (const destination of ["card", "cash", "bank_transfer", "card_terminal", "wallet"])
      assert.equal(
        refundConfirmBodyKey("unknown", destination),
        "console.money.r118.confirm.bodyUnknown",
        destination,
      );
  });
});
