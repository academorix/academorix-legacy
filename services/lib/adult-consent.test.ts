import { describe, expect, it } from "vitest";

import { ADULT_CONSENT_AGE, athleteDecidesConsent, guardianDecidesConsent } from "./adult-consent";

/* R6 (ACA-2584): the age rule every guardian consent write asks, on UTC calendar days. */

const at = (iso: string) => new Date(iso);

describe("guardianDecidesConsent", () => {
  it("a guardian decides for a child and never for an adult", () => {
    expect(ADULT_CONSENT_AGE).toBe(18);
    expect(guardianDecidesConsent("2015-06-30", at("2026-12-01T12:00:00Z"))).toBe(true);
    expect(guardianDecidesConsent("2000-01-15", at("2026-12-01T12:00:00Z"))).toBe(false);
  });

  it("the birthday boundary: allowed the day before the 18th birthday, refused on it (UTC)", () => {
    const dob = "2008-12-01";
    expect(guardianDecidesConsent(dob, at("2026-11-30T23:59:59.999Z"))).toBe(true);
    expect(guardianDecidesConsent(dob, at("2026-12-01T00:00:00.000Z"))).toBe(false);
    expect(guardianDecidesConsent(dob, at("2026-12-02T00:00:00.000Z"))).toBe(false);
  });

  it("born on 29 February: 18 on 1 March in a year without one", () => {
    expect(guardianDecidesConsent("2008-02-29", at("2026-02-28T23:00:00Z"))).toBe(true);
    expect(guardianDecidesConsent("2008-02-29", at("2026-03-01T00:00:00Z"))).toBe(false);
  });

  it("fails closed: a missing or unreadable birth date refuses the guardian", () => {
    const now = at("2026-12-01T12:00:00Z");
    for (const dob of [
      "",
      null,
      undefined,
      "unknown",
      "2015-13-45",
      20150630,
      new Date(Number.NaN),
    ])
      expect(guardianDecidesConsent(dob, now)).toBe(false);
  });

  it("reads a date column as well as a text one", () => {
    const now = at("2026-12-01T12:00:00Z");
    expect(guardianDecidesConsent(new Date("2015-06-30T00:00:00Z"), now)).toBe(true);
    expect(guardianDecidesConsent(new Date("2008-12-01T00:00:00Z"), now)).toBe(false);
    expect(guardianDecidesConsent("2015-06-30T00:00:00.000Z", now)).toBe(true);
  });
});

describe("athleteDecidesConsent (h3: the Footbar connect)", () => {
  it("the athlete decides from the 18th birthday (UTC), not the day before", () => {
    const dob = "2008-12-01";
    expect(athleteDecidesConsent(dob, at("2026-11-30T23:59:59.999Z"))).toBe(false);
    expect(athleteDecidesConsent(dob, at("2026-12-01T00:00:00.000Z"))).toBe(true);
    expect(athleteDecidesConsent("2015-06-30", at("2026-12-01T12:00:00Z"))).toBe(false);
  });

  it("an unreadable birth date: neither the athlete nor a guardian decides", () => {
    const now = at("2026-12-01T12:00:00Z");
    for (const dob of ["", null, undefined, "unknown", "2015-13-45", new Date(Number.NaN)]) {
      expect(athleteDecidesConsent(dob, now)).toBe(false);
      expect(guardianDecidesConsent(dob, now)).toBe(false);
    }
  });
});
