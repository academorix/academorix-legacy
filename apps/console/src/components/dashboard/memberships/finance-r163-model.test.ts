import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { discountSentences, hasOtherEligibility, type DiscountLike } from "./finance-r163-model";

describe("discountSentences", () => {
  const f = {
    value: "10%",
    targets: "memberships",
    money: (n: number) => `AED ${n / 100}`,
    date: (d: string) => d,
  };
  const d: DiscountLike = {
    kind: "percent",
    value: 1000,
    appliesTo: ["membership"],
    code: "SUMMER",
    validFrom: null,
    validUntil: "2026-12-31",
    maxRedemptions: 50,
    redemptions: 4,
    perPayerLimit: 1,
    minSubtotalMinor: 20000,
    stacksWithSibling: false,
    active: true,
    moreRules: false,
  };
  it("words every rule the record sets", () => {
    const keys = discountSentences(d, f).map((s) =>
      s.key.replace("console.finance.r163.promo.", ""),
    );
    assert.deepEqual(keys, [
      "what",
      "code.has",
      "valid.until",
      "limit.max",
      "perPayer",
      "minSpend",
      "eligible.anyone",
      "stack.larger",
    ]);
  });
  it("names the weekday limit and says more rules apply when the offer has other limits (X9)", () => {
    const s = discountSentences(
      { ...d, weekdays: [6, 1], moreRules: true },
      { ...f, weekday: (n) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][n]! },
    );
    const days = s.find((x) => x.key.endsWith("promo.weekdays"));
    assert.equal(days?.params?.days, "Mon, Sat");
    assert.ok(s.some((x) => x.key.endsWith("promo.moreRules")));
    assert.ok(!s.some((x) => x.key.endsWith("promo.eligible.anyone")));
  });
  it("never says 'anyone' when the eligibility is unknown (ACA-1073)", () => {
    for (const moreRules of [undefined, null]) {
      const s = discountSentences({ ...d, moreRules }, f);
      assert.ok(!s.some((x) => x.key.endsWith("promo.eligible.anyone")));
      assert.ok(!s.some((x) => x.key.endsWith("promo.moreRules")));
    }
  });
  it("hasOtherEligibility: any limit beyond the weekdays counts", () => {
    const none = {
      kinds: [],
      scopePaths: [],
      minAge: null,
      maxAge: null,
      resourceIds: [],
      coachIds: [],
    };
    assert.equal(hasOtherEligibility(none), false);
    assert.equal(hasOtherEligibility(null), null);
    assert.equal(hasOtherEligibility(undefined), null);
    assert.equal(hasOtherEligibility({ ...none, minAge: 8 }), true);
    assert.equal(hasOtherEligibility({ ...none, scopePaths: ["elite.u12"] }), true);
  });
  it("says so when it is off or has no code and no limits", () => {
    const keys = discountSentences(
      {
        ...d,
        code: null,
        validUntil: null,
        maxRedemptions: null,
        perPayerLimit: null,
        minSubtotalMinor: 0,
        stacksWithSibling: true,
        active: false,
        moreRules: false,
      },
      f,
    ).map((s) => s.key.replace("console.finance.r163.promo.", ""));
    assert.deepEqual(keys, [
      "what",
      "code.none",
      "valid.always",
      "limit.none",
      "eligible.anyone",
      "stack.adds",
      "off",
    ]);
  });
});
