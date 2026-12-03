import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cartStackingOffer } from "../stacking-model.ts";

/*
 * ACA-2492 AC3: the add-on cart (the Buy confirmation) shows the server's stacking offer only when
 * the higher plan includes the add-on being bought, and never the plan the academy is on.
 */

const offer = (plan: string, addOns: string[]) => ({
  plan,
  addOns,
  stackedMonthlyMinor: 24800,
  gapMonthlyMinor: 10000,
  planMonthlyMinor: 59900,
  passesGap: true,
  currency: "AED",
});

describe("cartStackingOffer", () => {
  it("shows the offer when the higher plan includes the add-on in the cart", () => {
    const o = offer("business", ["custom_domain", "shop"]);
    assert.equal(cartStackingOffer(o, "shop", "pro"), o);
  });

  it("hides an offer that covers only add-ons the academy already runs", () => {
    assert.equal(cartStackingOffer(offer("business", ["custom_domain"]), "shop", "pro"), null);
  });

  it("hides the offer for the plan the academy is already on", () => {
    assert.equal(cartStackingOffer(offer("pro", ["shop"]), "shop", "pro"), null);
  });

  it("shows nothing when the server answers no offer (none to compare, or an Ops exception)", () => {
    assert.equal(cartStackingOffer(null, "shop", "pro"), null);
    assert.equal(cartStackingOffer(undefined, "shop", null), null);
  });

  it("keeps the offer when the current plan is unknown", () => {
    const o = offer("business", ["shop"]);
    assert.equal(cartStackingOffer(o, "shop", null), o);
  });
});
