import { describe, expect, it } from "vitest";

import { guardianDecides } from "@academorix/domain";

import { trialistAgeOn, UNREADABLE_TRIALIST_AGE } from "../functions/trialist-age.function";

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

  it("reads an unreadable date as a child's, so the guardian decides", () => {
    expect(guardianDecides(trialistAgeOn("not-a-date", now))).toBe(true);
  });
});
