import { describe, expect, it } from "vitest";

import {
  MILEAGE_DISTANCE_MAX_M,
  MILEAGE_DISTANCE_MIN_M,
  MILEAGE_RATE_MAX_MINOR,
  checkMileageClaim,
  checkMileageRate,
  mileageAmountMinor,
  type MileageInput,
} from "../mileage";

/*
 * ACA-1507, mileage claims: the amount is worked out from the distance and the academy's rate in
 * integer minor units (never a float, never sent by a client); the journey is two named places, a
 * bounded distance in whole metres, one way or there and back, a day in the last year, a purpose.
 */

const TODAY = "2026-11-29";
const journey = (over: Partial<MileageInput> = {}): MileageInput => ({
  fromLabel: "Downtown Sports Park",
  toLabel: "Al Ain Football Centre",
  distanceM: 131_000,
  returnTrip: true,
  incurredOn: "2026-11-28",
  purpose: "Away match, U12 Girls",
  ...over,
});

describe("mileageAmountMinor", () => {
  it("the board's journey: 131 km each way at AED 0.80 a km is AED 209.60", () => {
    expect(mileageAmountMinor(131_000, true, 80)).toBe(20_960);
    expect(mileageAmountMinor(131_000, false, 80)).toBe(10_480);
  });

  it("rounds half up to a whole minor unit and is always an integer", () => {
    // 1,250 m at 1 minor unit a km = 1.25 -> 1; 1,500 m = 1.5 -> 2.
    expect(mileageAmountMinor(1_250, false, 1)).toBe(1);
    expect(mileageAmountMinor(1_500, false, 1)).toBe(2);
    for (const [m, r] of [
      [MILEAGE_DISTANCE_MAX_M, MILEAGE_RATE_MAX_MINOR],
      [12_345, 77],
      [MILEAGE_DISTANCE_MIN_M, 1],
    ])
      expect(Number.isSafeInteger(mileageAmountMinor(m ?? 0, true, r ?? 0))).toBe(true);
  });

  it("a rate of 0 earns nothing", () => {
    expect(mileageAmountMinor(50_000, true, 0)).toBe(0);
  });
});

describe("checkMileageClaim", () => {
  it("cleans the journey", () => {
    expect(checkMileageClaim(journey({ fromLabel: "  Downtown   Sports Park " }), TODAY)).toEqual({
      ok: true,
      journey: {
        fromLabel: "Downtown Sports Park",
        toLabel: "Al Ain Football Centre",
        distanceM: 131_000,
        returnTrip: true,
        incurredOn: "2026-11-28",
        purpose: "Away match, U12 Girls",
      },
    });
  });

  it("refuses missing places and the same place twice", () => {
    expect(checkMileageClaim(journey({ fromLabel: "" }), TODAY)).toEqual({
      ok: false,
      problem: "from",
    });
    expect(checkMileageClaim(journey({ toLabel: 3 }), TODAY)).toEqual({ ok: false, problem: "to" });
    expect(checkMileageClaim(journey({ toLabel: "downtown sports park" }), TODAY)).toEqual({
      ok: false,
      problem: "same_place",
    });
  });

  it("refuses a distance that is not whole metres within bounds", () => {
    for (const distanceM of [
      MILEAGE_DISTANCE_MIN_M - 1,
      MILEAGE_DISTANCE_MAX_M + 1,
      1_000.5,
      "131000",
      null,
    ])
      expect(checkMileageClaim(journey({ distanceM }), TODAY)).toEqual({
        ok: false,
        problem: "distance",
      });
  });

  it("refuses a trip that is not yes or no", () => {
    expect(checkMileageClaim(journey({ returnTrip: "yes" }), TODAY)).toEqual({
      ok: false,
      problem: "trip",
    });
  });

  it("refuses a day that is not real, in the future or over a year old", () => {
    expect(checkMileageClaim(journey({ incurredOn: "2026-13-01" }), TODAY)).toEqual({
      ok: false,
      problem: "date",
    });
    expect(checkMileageClaim(journey({ incurredOn: "2026-11-30" }), TODAY)).toEqual({
      ok: false,
      problem: "future",
    });
    expect(checkMileageClaim(journey({ incurredOn: "2025-11-28" }), TODAY)).toEqual({
      ok: false,
      problem: "too_old",
    });
    expect(checkMileageClaim(journey({ incurredOn: "2025-11-29" }), TODAY).ok).toBe(true);
  });

  it("refuses a missing or long purpose", () => {
    expect(checkMileageClaim(journey({ purpose: "ab" }), TODAY)).toEqual({
      ok: false,
      problem: "purpose",
    });
    expect(checkMileageClaim(journey({ purpose: "x".repeat(201) }), TODAY)).toEqual({
      ok: false,
      problem: "purpose",
    });
  });
});

describe("checkMileageRate", () => {
  it("whole minor units from 0 to the maximum", () => {
    expect(checkMileageRate(80)).toBe(80);
    expect(checkMileageRate(0)).toBe(0);
    expect(checkMileageRate(MILEAGE_RATE_MAX_MINOR)).toBe(MILEAGE_RATE_MAX_MINOR);
    for (const bad of [-1, MILEAGE_RATE_MAX_MINOR + 1, 0.8, "80", null])
      expect(checkMileageRate(bad)).toBeUndefined();
  });
});
