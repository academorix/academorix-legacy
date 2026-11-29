import { describe, expect, it } from "vitest";

import {
  DEFAULT_RESIDENT_PRICING,
  residentDiscountsError,
  residentPrice,
  residentProofError,
} from "../resident-pricing";

const plan = "pln_01JQTEST";
const on = { ...DEFAULT_RESIDENT_PRICING, enabled: true, discounts: { [plan]: { percent: 20 } } };

describe("resident price", () => {
  it("discounts a verified resident", () => {
    expect(
      residentPrice({ priceMinor: 50_000, planId: plan, settings: on, residencyVerified: true }),
    ).toEqual({ priceMinor: 40_000, standardMinor: 50_000, discountMinor: 10_000, resident: true });
  });

  it("charges the full price when unverified or self-declared", () => {
    expect(
      residentPrice({ priceMinor: 50_000, planId: plan, settings: on, residencyVerified: false }),
    ).toMatchObject({ priceMinor: 50_000, discountMinor: 0, resident: false });
  });

  it("charges the full price while the setting is off", () => {
    const off = { ...on, enabled: false };
    expect(
      residentPrice({ priceMinor: 50_000, planId: plan, settings: off, residencyVerified: true })
        .priceMinor,
    ).toBe(50_000);
  });

  it("applies a fixed amount, never below zero, and only to a plan with a discount", () => {
    const fixed = { ...on, discounts: { [plan]: { fixedMinor: 99_999 } } };
    expect(
      residentPrice({ priceMinor: 50_000, planId: plan, settings: fixed, residencyVerified: true })
        .priceMinor,
    ).toBe(0);
    expect(
      residentPrice({
        priceMinor: 50_000,
        planId: "pln_other",
        settings: on,
        residencyVerified: true,
      }).resident,
    ).toBe(false);
    expect(
      residentPrice({ priceMinor: 50_000, planId: null, settings: on, residencyVerified: true })
        .resident,
    ).toBe(false);
  });

  it("validates the settings values", () => {
    expect(residentDiscountsError({ [plan]: { percent: 15 } })).toBeNull();
    expect(residentDiscountsError({ [plan]: { fixedMinor: 5_000 } })).toBeNull();
    for (const bad of [
      [],
      { [plan]: {} },
      { [plan]: { percent: 10, fixedMinor: 100 } },
      { [plan]: { percent: 101 } },
      { [plan]: { fixedMinor: 1.5 } },
      { team_x: { percent: 10 } },
    ])
      expect(residentDiscountsError(bad), JSON.stringify(bad)).not.toBeNull();
    expect(residentProofError(["national_id"])).toBeNull();
    expect(residentProofError(["emirates_id", "gcc_id"])).toBeNull();
    expect(residentProofError([])).not.toBeNull();
    expect(residentProofError(["medical_form"])).not.toBeNull();
  });
});
