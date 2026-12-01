import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { checkRegionPrices, regionalPlanPrice } from "../functions/region-price.function";

/* Row 20.18: a membership plan's price per commercial region. */

const dubai = newPublicId("region");
const cairo = newPublicId("region");
const plan = {
  priceMinor: 50_000,
  currency: "AED",
  regionPrices: [
    { regionId: dubai, priceMinor: 60_000, currency: "AED" },
    { regionId: cairo, priceMinor: 900_000, currency: "EGP" },
  ],
};

describe("regional plan price", () => {
  it("uses the region's price in the invoice currency", () => {
    expect(regionalPlanPrice(plan, dubai, "AED")).toEqual({ priceMinor: 60_000, currency: "AED" });
    expect(regionalPlanPrice(plan, cairo, "EGP")).toEqual({
      priceMinor: 900_000,
      currency: "EGP",
    });
  });

  it("falls back to the base price with no region, no entry, or another currency", () => {
    const base = { priceMinor: 50_000, currency: "AED" };
    expect(regionalPlanPrice(plan, null, "AED")).toEqual(base);
    expect(regionalPlanPrice(plan, newPublicId("region"), "AED")).toEqual(base);
    expect(regionalPlanPrice(plan, cairo, "AED")).toEqual(base);
    expect(regionalPlanPrice({ priceMinor: 1, currency: "AED" }, dubai, "AED").priceMinor).toBe(1);
  });

  it("validates client lists", () => {
    expect(checkRegionPrices(undefined)).toEqual([]);
    expect(checkRegionPrices(plan.regionPrices)).toEqual(plan.regionPrices);
    for (const bad of [
      [{ regionId: "team_x", priceMinor: 1, currency: "AED" }],
      [{ regionId: dubai, priceMinor: 1.5, currency: "AED" }],
      [{ regionId: dubai, priceMinor: 1, currency: "aed" }],
      [plan.regionPrices[0]!, plan.regionPrices[0]!],
    ])
      expect(() => checkRegionPrices(bad)).toThrow();
  });
});
