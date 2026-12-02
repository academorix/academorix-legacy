import { describe, expect, it } from "vitest";

import {
  guardianLoginHelpVerdict,
  isLoginHelpChannel,
  loginHelpTargetMatches,
  normalizeLoginHelpTarget,
} from "../login-help";

/*
 * ACA-2776: a guardian helps a minor back into their own login. Only an active guardian with
 * parental authority, only for a minor who still has a login here, and the new sign-in invite only
 * to the address or verified number the athlete's account already holds.
 */

const base = {
  linkStatus: "active",
  parentalAuthority: true,
  athleteStatus: "active",
  hasLogin: true,
  dateOfBirth: "2012-05-10",
  today: "2026-11-30",
  handedOver: false,
} as const;

describe("guardianLoginHelpVerdict", () => {
  it("lets an active guardian with parental authority help a minor who has a login", () => {
    expect(guardianLoginHelpVerdict(base)).toEqual({ ok: true });
  });

  it("refuses anyone without an active link first, whatever else is true", () => {
    for (const linkStatus of [null, "former", "suspended", "pending_claim", "pending_confirmation"])
      expect(
        guardianLoginHelpVerdict({
          ...base,
          linkStatus,
          parentalAuthority: false,
          hasLogin: false,
          dateOfBirth: "2000-01-01",
        }),
      ).toEqual({ ok: false, refusal: "not_guardian" });
  });

  it("refuses for an athlete who has left", () => {
    for (const athleteStatus of ["archived", "left"])
      expect(guardianLoginHelpVerdict({ ...base, athleteStatus })).toEqual({
        ok: false,
        refusal: "not_active",
      });
  });

  it("refuses from the 18th birthday on the academy's day, after the handover, and for no date", () => {
    expect(
      guardianLoginHelpVerdict({ ...base, dateOfBirth: "2008-11-30", today: "2026-11-30" }),
    ).toEqual({ ok: false, refusal: "adult" });
    // The day before the birthday is still a minor's.
    expect(
      guardianLoginHelpVerdict({ ...base, dateOfBirth: "2008-12-01", today: "2026-11-30" }),
    ).toEqual({ ok: true });
    expect(guardianLoginHelpVerdict({ ...base, handedOver: true })).toEqual({
      ok: false,
      refusal: "adult",
    });
    for (const dateOfBirth of [null, "", "not a day", "2010-02-29"])
      expect(guardianLoginHelpVerdict({ ...base, dateOfBirth })).toEqual({
        ok: false,
        refusal: "adult",
      });
  });

  it("refuses a guardian the academy marked without parental authority", () => {
    expect(guardianLoginHelpVerdict({ ...base, parentalAuthority: false })).toEqual({
      ok: false,
      refusal: "no_parental_authority",
    });
  });

  it("refuses when the athlete has no login of their own yet", () => {
    expect(guardianLoginHelpVerdict({ ...base, hasLogin: false })).toEqual({
      ok: false,
      refusal: "no_login",
    });
  });
});

describe("normalizeLoginHelpTarget", () => {
  it("reads an address trimmed and lower-cased, and refuses anything that is not one", () => {
    expect(normalizeLoginHelpTarget("email", "  Lina.Own@Example.COM ")).toBe(
      "lina.own@example.com",
    );
    expect(normalizeLoginHelpTarget("email", "lina")).toBeNull();
    expect(normalizeLoginHelpTarget("email", 42)).toBeNull();
    expect(normalizeLoginHelpTarget("email", `${"a".repeat(250)}@x.io`)).toBeNull();
  });

  it("reads a number in E.164 with its punctuation removed and 00 as +", () => {
    expect(normalizeLoginHelpTarget("phone", "+971 (50) 123-4567")).toBe("+971501234567");
    expect(normalizeLoginHelpTarget("phone", "00971501234567")).toBe("+971501234567");
    expect(normalizeLoginHelpTarget("phone", "0501234567")).toBeNull();
    expect(normalizeLoginHelpTarget("phone", "+0501234567")).toBeNull();
    expect(normalizeLoginHelpTarget("phone", null)).toBeNull();
  });

  it("knows its two channels only", () => {
    expect(isLoginHelpChannel("email")).toBe(true);
    expect(isLoginHelpChannel("phone")).toBe(true);
    expect(isLoginHelpChannel("whatsapp")).toBe(false);
  });
});

describe("loginHelpTargetMatches", () => {
  const account = { email: "lina@example.com", phone: "+971501234567", phoneVerified: true };

  it("matches the account's own address, case and spaces aside", () => {
    expect(loginHelpTargetMatches("email", " LINA@example.com", account)).toBe(true);
    expect(loginHelpTargetMatches("email", "mum@example.com", account)).toBe(false);
    expect(loginHelpTargetMatches("email", "lina@example.com", { ...account, email: null })).toBe(
      false,
    );
  });

  it("matches the account's number only when it is verified", () => {
    expect(loginHelpTargetMatches("phone", "+971 50 123 4567", account)).toBe(true);
    expect(loginHelpTargetMatches("phone", "+971501234568", account)).toBe(false);
    expect(
      loginHelpTargetMatches("phone", "+971501234567", { ...account, phoneVerified: false }),
    ).toBe(false);
    expect(
      loginHelpTargetMatches("phone", "+971501234567", { ...account, phoneVerified: null }),
    ).toBe(false);
    expect(loginHelpTargetMatches("phone", "+971501234567", { ...account, phone: null })).toBe(
      false,
    );
  });

  it("never matches a value that is not one, even against an empty record", () => {
    expect(loginHelpTargetMatches("email", "", { ...account, email: "" })).toBe(false);
    expect(loginHelpTargetMatches("phone", "", { ...account, phone: "" })).toBe(false);
  });
});
