import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  ADULT_CONSENT_AGE,
  ADULT_DECIDES_CONSENT,
  CONSENT_AGE_UNREADABLE,
  consentDeciderAge,
  guardianDecidesConsent,
} from "../adult-consent";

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

describe("the two refusals of a guardian's decision (CTO 2 Dec)", () => {
  const en = JSON.parse(
    readFileSync(join(__dirname, "../../../../packages/figentra/i18n/assets/lang/en.json"), "utf8"),
  ) as Record<string, string>;
  // ACA-3070: the age-unreadable code's words moved to the public `errors` namespace (key = the code).
  const errors = JSON.parse(
    readFileSync(
      join(__dirname, "../../../../packages/academorix/domain/assets/lang/en/errors.json"),
      "utf8",
    ),
  ) as Record<string, string>;

  it("the server's words are the English catalogue's, the catalogue being the source", () => {
    expect(ADULT_DECIDES_CONSENT).toBe(en["error.code.safety_adult_decides_consent"]);
    expect(CONSENT_AGE_UNREADABLE).toBe(errors["safety_consent_age_unreadable"]);
  });

  it("an unknown age and 18 or over are separate reasons, never one", () => {
    const now = at("2026-12-01T12:00:00Z");
    expect(consentDeciderAge("2015-06-30", now)).toBe("child");
    expect(consentDeciderAge("2008-12-01", now)).toBe("adult");
    expect(consentDeciderAge("2000-01-15", now)).toBe("adult");
    for (const dob of ["", null, undefined, "15/01/2015", "2015-13-45", new Date(Number.NaN)])
      expect(consentDeciderAge(dob, now)).toBe("unknown");
    expect(ADULT_DECIDES_CONSENT).not.toBe(CONSENT_AGE_UNREADABLE);
  });
});
