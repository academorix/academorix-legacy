import { describe, expect, it } from "vitest";

import { guardianDecides, trialVideoConsentGiverError } from "@academorix/domain";

import {
  trialistAgeOn,
  trialistConsentAgeOn,
  UNREADABLE_TRIALIST_AGE,
} from "../functions/trialist-age.function";

const now = new Date("2026-12-01T10:00:00Z");

describe("trialistAgeOn (ACA-3021)", () => {
  it("reads a good date of birth in whole years", () => {
    expect(trialistAgeOn("2016-12-02", now)).toBe(9);
    expect(trialistAgeOn("2016-12-01", now)).toBe(10);
    expect(trialistAgeOn("2007-01-01", now)).toBe(19);
  });

  it("never answers NaN for an unreadable date of birth", () => {
    for (const bad of ["", "not-a-date", "2016-13-45", "garbage", null, undefined]) {
      const age = trialistAgeOn(bad as string | null | undefined, now);
      expect(Number.isFinite(age)).toBe(true);
      expect(age).toBe(UNREADABLE_TRIALIST_AGE);
    }
  });

  it("shows an unreadable date as a child's age on the board", () => {
    expect(guardianDecides(trialistAgeOn("not-a-date", now))).toBe(true);
  });
});

describe("trialistConsentAgeOn (R6, ACA-2584: the video consent age fails closed)", () => {
  it("reads a good date of birth in whole years, as trialistAgeOn does", () => {
    expect(trialistConsentAgeOn("2016-12-02", now)).toBe(9);
    expect(trialistConsentAgeOn("2007-01-01", now)).toBe(19);
    expect(
      trialVideoConsentGiverError("guardian", trialistConsentAgeOn("2016-12-02", now)),
    ).toBeNull();
    expect(
      trialVideoConsentGiverError("trialist", trialistConsentAgeOn("2007-01-01", now)),
    ).toBeNull();
  });

  it("an unreadable date of birth fits neither giver", () => {
    for (const bad of ["", "not-a-date", "2016-13-45", "garbage", null, undefined]) {
      const age = trialistConsentAgeOn(bad as string | null | undefined, now);
      expect(Number.isFinite(age)).toBe(false);
      expect(trialVideoConsentGiverError("guardian", age)).toMatch(/date of birth/);
      expect(trialVideoConsentGiverError("trialist", age)).toMatch(/date of birth/);
    }
  });
});
