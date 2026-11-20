import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  badPolicyNumbers,
  numberInRange,
  sentTermsFor,
  versionInEffectOn,
} from "./pricing-terms-model";

const v = (
  from: string,
  price: number,
  until: string | null = null,
  archivedAt: string | null = null,
) => ({
  priceMinor: price,
  currency: "AED",
  effectiveFrom: from,
  effectiveUntil: until,
  archivedAt,
});

describe("sentTermsFor", () => {
  const values = { sessionsPerCycle: 8, reserveOnBooking: true, credits: 10, validityDays: null };
  it("a plan keeps the version's other terms and sets cycle and reserve", () => {
    assert.deepEqual(sentTermsFor("plan", { sessionsPerWeek: 2 }, values), {
      sessionsPerWeek: 2,
      allowanceMode: "fixed_cycle",
      sessionsPerCycle: 8,
      reserveOnBooking: true,
    });
  });
  it("a pack sends credits and a validity only when typed", () => {
    assert.deepEqual(sentTermsFor("pack", null, values), { credits: 10 });
    assert.deepEqual(sentTermsFor("pack", null, { ...values, validityDays: 90 }), {
      credits: 10,
      validityDays: 90,
    });
  });
  it("pay as you go sends none", () => assert.equal(sentTermsFor("payg", null, values), null));
});

describe("versionInEffectOn", () => {
  const cur = v("2026-01-01", 100);
  const next = v("2026-12-01", 150);
  it("is today's version before a scheduled one starts", () => {
    assert.equal(versionInEffectOn(cur, [next], "2026-11-20")?.priceMinor, 100);
  });
  it("is the scheduled version once it has started", () => {
    assert.equal(versionInEffectOn(cur, [next], "2026-12-05")?.priceMinor, 150);
  });
  it("ignores archived versions and ended ones", () => {
    assert.equal(
      versionInEffectOn(cur, [v("2026-12-01", 150, null, "x")], "2026-12-05")?.priceMinor,
      100,
    );
    assert.equal(versionInEffectOn(v("2026-01-01", 100, "2026-06-01"), [], "2026-07-01"), null);
  });
});

describe("policy numbers", () => {
  it("accepts whole numbers inside the bounds only", () => {
    assert.equal(numberInRange(24, 0, 168), true);
    assert.equal(numberInRange(null, 0, 168), false);
    assert.equal(numberInRange(1.5, 0, 168), false);
    assert.equal(numberInRange(169, 0, 168), false);
  });
  it("lists the blank or out-of-range fields", () => {
    assert.deepEqual(
      badPolicyNumbers({ cancelWindowHours: 24, holdMinutes: null, creditExpiryDays: 900 }),
      ["holdMinutes", "creditExpiryDays"],
    );
  });
});
