import { describe, expect, it } from "vitest";

import { isIsoDay, splitProblem, splitTotalOk, windowProblem, type SplitRow } from "./school-split";

const pct = (value: number, validFrom: string, validTo: string | null = null): SplitRow => ({
  splitKind: "percent",
  splitValue: value,
  validFrom,
  validTo,
});

describe("splitProblem", () => {
  it("accepts a whole percent 1 to 100 and a positive whole fixed amount", () => {
    expect(splitProblem("percent", 1)).toBeNull();
    expect(splitProblem("percent", 100)).toBeNull();
    expect(splitProblem("fixed_minor", 25_000)).toBeNull();
  });

  it("refuses a float, zero, a negative, a percent above 100 and an unknown kind", () => {
    expect(splitProblem("percent", 12.5)).not.toBeNull();
    expect(splitProblem("percent", 0)).not.toBeNull();
    expect(splitProblem("percent", 101)).not.toBeNull();
    expect(splitProblem("fixed_minor", -5)).not.toBeNull();
    expect(splitProblem("fixed_minor", 10.5)).not.toBeNull();
    expect(splitProblem("fixed_minor", 2_147_483_648)).not.toBeNull();
    expect(splitProblem("share", 50)).not.toBeNull();
    expect(splitProblem("percent", "50")).not.toBeNull();
  });
});

describe("dates", () => {
  it("accepts real calendar days only", () => {
    expect(isIsoDay("2026-09-01")).toBe(true);
    expect(isIsoDay("2026-02-30")).toBe(false);
    expect(isIsoDay("01/09/2026")).toBe(false);
    expect(isIsoDay(20260901)).toBe(false);
  });

  it("an end before the start is refused; an open end is fine", () => {
    expect(windowProblem("2026-09-01", null)).toBeNull();
    expect(windowProblem("2026-09-01", "2026-09-01")).toBeNull();
    expect(windowProblem("2026-09-01", "2026-08-31")).not.toBeNull();
    expect(windowProblem("nope", null)).not.toBeNull();
  });
});

describe("splitTotalOk", () => {
  it("two shares that add up to 100 on the same days pass; 101 does not", () => {
    expect(splitTotalOk([pct(60, "2026-09-01")], pct(40, "2026-09-01"))).toBe(true);
    expect(splitTotalOk([pct(60, "2026-09-01")], pct(41, "2026-09-01"))).toBe(false);
  });

  it("shares on days that do not overlap never add up", () => {
    const first = pct(80, "2026-09-01", "2026-12-31");
    expect(splitTotalOk([first], pct(80, "2027-01-01"))).toBe(true);
    // The day after the first one ends, and the day it ends (inclusive) counts as overlap.
    expect(splitTotalOk([first], pct(80, "2026-12-31"))).toBe(false);
  });

  it("an existing share that starts inside the candidate's window counts", () => {
    const later = pct(70, "2026-11-01");
    expect(splitTotalOk([later], pct(40, "2026-09-01"))).toBe(false);
    expect(splitTotalOk([later], pct(40, "2026-09-01", "2026-10-31"))).toBe(true);
  });

  it("fixed amounts neither count nor are limited", () => {
    const fixed: SplitRow = {
      splitKind: "fixed_minor",
      splitValue: 50_000,
      validFrom: "2026-09-01",
      validTo: null,
    };
    expect(splitTotalOk([pct(100, "2026-09-01")], fixed)).toBe(true);
    expect(splitTotalOk([fixed], pct(100, "2026-09-01"))).toBe(true);
  });

  it("with no other shares a lone 100 percent passes", () => {
    expect(splitTotalOk([], pct(100, "2026-09-01"))).toBe(true);
  });
});
