import { describe, expect, it } from "vitest";

import {
  ADULT_EMPLOYEE,
  adultOnFrom,
  adultOnToKeep,
  canBeInCharge,
  checkAdultInCharge,
  checkStaffAssignment,
  isLimitedStaff,
  isUnder18,
  NO_ADULT_IN_CHARGE_MESSAGE,
  REQUIRED_CREDENTIALS,
  requiredCredentialsFor,
  type StaffCredential,
  type StaffStanding,
} from "../../../index";

// ACA-1372 (CTO ruling 27 Nov, final 2 Dec): staff under 18 and volunteers pass the same
// credential gate, are never the only adult in charge, and never see medical, safeguarding or
// payroll data.

const TODAY = "2026-12-02";
const youth: StaffStanding = { volunteer: false, adultOn: "2027-05-01" };
const volunteer: StaffStanding = { volunteer: true, adultOn: null };

describe("the 18th birthday", () => {
  it("is the same day 18 years on", () => {
    expect(adultOnFrom("2009-05-01")).toBe("2027-05-01");
  });

  it("is 1 March for a 29 February birthday in a common year", () => {
    expect(adultOnFrom("2008-02-29")).toBe("2026-03-01");
  });

  it("keeps only a birthday still ahead, never the date of birth", () => {
    expect(adultOnToKeep("2009-05-01", TODAY)).toBe("2027-05-01");
    expect(adultOnToKeep("1990-01-01", TODAY)).toBeNull();
    expect(adultOnToKeep("2008-12-02", TODAY)).toBeNull(); // turns 18 today
  });
});

describe("who the ruling limits", () => {
  it("limits someone under 18 until their 18th birthday", () => {
    expect(isUnder18(youth, TODAY)).toBe(true);
    expect(isLimitedStaff(youth, TODAY)).toBe(true);
    expect(isLimitedStaff(youth, "2027-05-01")).toBe(false);
  });

  it("limits a volunteer of any age", () => {
    expect(isLimitedStaff(volunteer, TODAY)).toBe(true);
    expect(isLimitedStaff({ volunteer: true, adultOn: "2027-05-01" }, "2030-01-01")).toBe(true);
  });

  it("leaves an adult employee, and a staff member with no record, unlimited", () => {
    expect(isLimitedStaff(ADULT_EMPLOYEE, TODAY)).toBe(false);
    expect(isLimitedStaff(undefined, TODAY)).toBe(false);
    expect(canBeInCharge(undefined, TODAY)).toBe(true);
  });
});

describe("the credential gate has no exemption", () => {
  const creds = (staffId: string): StaffCredential[] =>
    REQUIRED_CREDENTIALS.filter((k) => k !== "background_check").map((kind, i) => ({
      id: `crd_${i}`,
      staffId: staffId as never,
      kind,
      issuer: "Body",
      referenceLast4: null,
      issuedOn: "2026-01-01",
      expiresOn: "2028-01-01",
      verifiedBy: "usr_x" as never,
    }));

  it("asks under 18s and volunteers for the same credentials as staff", () => {
    expect(requiredCredentialsFor(youth)).toEqual(REQUIRED_CREDENTIALS);
    expect(requiredCredentialsFor(volunteer)).toEqual(REQUIRED_CREDENTIALS);
    expect(requiredCredentialsFor(undefined)).toEqual(REQUIRED_CREDENTIALS);
  });

  it("blocks a volunteer or an under 18 with no background check, as any staff member", () => {
    for (const s of [youth, volunteer, ADULT_EMPLOYEE]) {
      const check = checkStaffAssignment(creds("stf_1"), "stf_1", TODAY, requiredCredentialsFor(s));
      expect(check.ok).toBe(false);
      expect(check.blocking).toEqual([{ kind: "background_check", status: "missing" }]);
    }
  });
});

describe("an adult in charge of every session", () => {
  const standings = new Map<string, StaffStanding>([
    ["stf_youth", youth],
    ["stf_vol", volunteer],
    ["stf_adult", ADULT_EMPLOYEE],
  ]);
  const of = (id: string) => standings.get(id);

  it("refuses a session left with only under 18s and volunteers", () => {
    expect(checkAdultInCharge(["stf_youth"], of, TODAY)).toEqual({
      ok: false,
      message: NO_ADULT_IN_CHARGE_MESSAGE,
    });
    expect(checkAdultInCharge(["stf_youth", "stf_vol"], of, TODAY).ok).toBe(false);
  });

  it("accepts them alongside an adult employee", () => {
    expect(checkAdultInCharge(["stf_youth", "stf_adult"], of, TODAY).ok).toBe(true);
    expect(checkAdultInCharge(["stf_vol", "stf_unrecorded"], of, TODAY).ok).toBe(true);
  });

  it("accepts the youth on their 18th birthday", () => {
    expect(checkAdultInCharge(["stf_youth"], of, "2027-05-01").ok).toBe(true);
  });

  it("leaves an empty list to the session's own coach rule", () => {
    expect(checkAdultInCharge([], of, TODAY).ok).toBe(true);
  });
});
