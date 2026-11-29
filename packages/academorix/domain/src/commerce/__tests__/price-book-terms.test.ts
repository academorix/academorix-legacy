import { describe, expect, it } from "vitest";

import { ANY_ELIGIBILITY, eligibilityOf, offerFitsChild, offerTerms } from "../price-book";

describe("offerTerms (spec 058 §3)", () => {
  it("fills plan defaults and keeps the mode's count only", () => {
    expect(offerTerms("plan", { allowanceMode: "fixed_cycle", sessionsPerCycle: 13 })).toEqual({
      allowanceMode: "fixed_cycle",
      sessionsPerCycle: 13,
      sessionsPerWeek: null,
      allowedDays: [],
      cycleAnchor: "calendar_month",
      graceDays: 0,
      reserveOnBooking: true,
      carryoverMax: 0,
    });
    const weekly = offerTerms("plan", {
      allowanceMode: "weekly_frequency",
      sessionsPerWeek: 2,
      sessionsPerCycle: 99,
      allowedDays: [3, 1, 3],
      reserveOnBooking: false,
      unknown: "dropped",
    });
    expect(weekly).toMatchObject({
      sessionsPerWeek: 2,
      sessionsPerCycle: null,
      allowedDays: [1, 3],
    });
    expect(weekly).not.toHaveProperty("unknown");
  });

  it("refuses a plan without its count or with bad values", () => {
    expect(() => offerTerms("plan", {})).toThrow(/allowanceMode/);
    expect(() => offerTerms("plan", { allowanceMode: "fixed_cycle" })).toThrow(/sessionsPerCycle/);
    expect(() =>
      offerTerms("plan", { allowanceMode: "weekly_frequency", sessionsPerWeek: 1.5 }),
    ).toThrow(/sessionsPerWeek/);
    expect(() =>
      offerTerms("plan", { allowanceMode: "fixed_cycle", sessionsPerCycle: 4, allowedDays: [7] }),
    ).toThrow(/allowedDays/);
    expect(() =>
      offerTerms("plan", { allowanceMode: "fixed_cycle", sessionsPerCycle: 4, graceDays: -1 }),
    ).toThrow(/graceDays/);
  });

  it("packs need credits and default to 90 days; PAYG has no terms", () => {
    expect(offerTerms("pack", { credits: 10 })).toEqual({ credits: 10, validityDays: 90 });
    expect(offerTerms("pack", { credits: 5, validityDays: 30 })).toEqual({
      credits: 5,
      validityDays: 30,
    });
    expect(() => offerTerms("pack", { credits: 0 })).toThrow(/credits/);
    expect(offerTerms("payg", { credits: 3 })).toEqual({});
  });
});

describe("eligibilityOf", () => {
  it("defaults to any and dedupes", () => {
    expect(eligibilityOf()).toEqual(ANY_ELIGIBILITY);
    expect(eligibilityOf({ kinds: ["training", "training"], weekdays: [5, 0], minAge: 8 })).toEqual(
      { ...ANY_ELIGIBILITY, kinds: ["training"], weekdays: [0, 5], minAge: 8 },
    );
  });

  it("refuses bad shapes and an inverted age band", () => {
    expect(() => eligibilityOf({ kinds: "training" })).toThrow(/kinds/);
    expect(() => eligibilityOf({ minAge: 12, maxAge: 8 })).toThrow(/minAge/);
    expect(() => eligibilityOf({ maxAge: -1 })).toThrow(/maxAge/);
  });
});

describe("billing day 1: offers that fit a child (item 8)", () => {
  const any = eligibilityOf({});
  it("programme and age decide; session-level limits don't", () => {
    const child = {
      programmePaths: ["acad.dubai.u10"],
      dateOfBirth: "2017-03-01",
      today: "2026-11-14",
    };
    expect(offerFitsChild(any, child)).toBe(true);
    expect(offerFitsChild(eligibilityOf({ scopePaths: ["acad.dubai"] }), child)).toBe(true);
    expect(offerFitsChild(eligibilityOf({ scopePaths: ["acad.riyadh"] }), child)).toBe(false);
    expect(offerFitsChild(eligibilityOf({ minAge: 10 }), child)).toBe(false);
    expect(offerFitsChild(eligibilityOf({ minAge: 8, maxAge: 10 }), child)).toBe(true);
    expect(offerFitsChild(eligibilityOf({ minAge: 8 }), { ...child, dateOfBirth: null })).toBe(
      false,
    );
    expect(offerFitsChild(eligibilityOf({ weekdays: [1] }), child)).toBe(true);
  });
});
