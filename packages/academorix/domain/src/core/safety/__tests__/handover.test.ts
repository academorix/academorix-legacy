import { describe, expect, it } from "vitest";

import {
  academyDay,
  ageOnDay,
  birthdayAt,
  GUARDIAN_SHARE_AREAS,
  handoverStage,
  HANDOVER_NOTICE_DAYS,
  isGuardianShareArea,
  ownLoginInvitePlan,
  ownLoginMinAgeOf,
  sharedLinkOf,
} from "../autonomy";

/*
 * ACA-2775: the rules behind an athlete's own login (13+ by the academy's rule, a guardian's yes for
 * a minor) and the 18th-birthday handover (told 30 days before, taken over on the day, in the
 * academy's own time zone).
 */

describe("birthdayAt", () => {
  it("is the day ageOn counts the birthday, 29 February included", () => {
    expect(birthdayAt("2008-06-15", 18)).toBe("2026-06-15");
    // 2026 has no 29 February: ageOn makes them 18 on 1 March.
    expect(birthdayAt("2008-02-29", 18)).toBe("2026-03-01");
    expect(ageOnDay("2008-02-29", "2026-02-28")).toBe(17);
    expect(ageOnDay("2008-02-29", "2026-03-01")).toBe(18);
    // A leap year keeps it.
    expect(birthdayAt("2010-02-29", 18)).toBeNull(); // 2010 had no 29 February: unreadable
    expect(birthdayAt("2012-02-29", 18)).toBe("2030-03-01");
    expect(birthdayAt("2004-02-29", 24)).toBe("2028-02-29");
  });

  it("is null for anything that is not a real day", () => {
    expect(birthdayAt("garbage", 18)).toBeNull();
    expect(birthdayAt(null, 18)).toBeNull();
    expect(birthdayAt("2008-13-01", 18)).toBeNull();
    expect(birthdayAt("2008-06-15", -1)).toBeNull();
    expect(birthdayAt("2008-06-15", 1.5)).toBeNull();
  });
});

describe("handoverStage", () => {
  const dob = "2008-12-30"; // 18 on 2026-12-30
  it("does nothing more than 30 days out", () => {
    expect(handoverStage(dob, "2026-11-29")).toBe("none"); // 31 days
    expect(handoverStage(dob, "2020-01-01")).toBe("none");
  });

  it("tells them from 30 days before to the day before", () => {
    expect(HANDOVER_NOTICE_DAYS).toBe(30);
    expect(handoverStage(dob, "2026-11-30")).toBe("notice"); // 30 days
    expect(handoverStage(dob, "2026-12-29")).toBe("notice"); // 1 day
  });

  it("hands over on the day and every day after", () => {
    expect(handoverStage(dob, "2026-12-30")).toBe("due");
    expect(handoverStage(dob, "2040-01-01")).toBe("due");
  });

  it("fails closed on an unreadable date of birth or day", () => {
    expect(handoverStage("not a date", "2026-12-30")).toBe("none");
    expect(handoverStage(undefined, "2026-12-30")).toBe("none");
    expect(handoverStage(dob, "30/12/2026")).toBe("none");
  });
});

describe("academyDay", () => {
  // 21:30 UTC on 29 Dec is already 30 Dec in Dubai (UTC+4) and still 29 Dec in New York.
  const now = new Date(Date.UTC(2026, 11, 29, 21, 30));
  it("reads the day in the academy's own zone", () => {
    expect(academyDay(now, "Asia/Dubai")).toBe("2026-12-30");
    expect(academyDay(now, "America/New_York")).toBe("2026-12-29");
    expect(handoverStage("2008-12-30", academyDay(now, "Asia/Dubai"))).toBe("due");
    expect(handoverStage("2008-12-30", academyDay(now, "America/New_York"))).toBe("notice");
  });

  it("counts an unknown or missing zone as UTC", () => {
    expect(academyDay(now, "Mars/Olympus")).toBe("2026-12-29");
    expect(academyDay(now, null)).toBe("2026-12-29");
    expect(academyDay(now, "")).toBe("2026-12-29");
  });
});

describe("ownLoginMinAgeOf", () => {
  it("clamps the academy setting to 13 to 18", () => {
    expect(ownLoginMinAgeOf(15)).toBe(15);
    expect(ownLoginMinAgeOf(8)).toBe(13);
    expect(ownLoginMinAgeOf(25)).toBe(18);
    expect(ownLoginMinAgeOf(14.5)).toBe(13);
    expect(ownLoginMinAgeOf("16")).toBe(13);
    expect(ownLoginMinAgeOf(undefined)).toBe(13);
  });
});

describe("ownLoginInvitePlan", () => {
  const today = "2026-11-30";
  const aged = (years: number) => `${2026 - years}-06-01`;

  it("refuses under the academy minimum, and never under 13", () => {
    expect(
      ownLoginInvitePlan({ dateOfBirth: aged(14), minAgeSetting: 16, today, by: "staff" }),
    ).toEqual({ ok: false, reason: "under_min_age" });
    expect(
      ownLoginInvitePlan({ dateOfBirth: aged(12), minAgeSetting: 8, today, by: "guardian" }),
    ).toEqual({ ok: false, reason: "under_min_age" });
    expect(
      ownLoginInvitePlan({ dateOfBirth: aged(17), minAgeSetting: 18, today, by: "guardian" }),
    ).toEqual({ ok: false, reason: "under_min_age" });
  });

  it("refuses an unreadable date of birth", () => {
    expect(
      ownLoginInvitePlan({ dateOfBirth: "soon", minAgeSetting: 13, today, by: "staff" }),
    ).toEqual({ ok: false, reason: "unreadable_date_of_birth" });
  });

  it("holds a minor's invite from staff for a guardian's yes", () => {
    expect(
      ownLoginInvitePlan({ dateOfBirth: aged(15), minAgeSetting: 13, today, by: "staff" }),
    ).toEqual({ ok: true, needsGuardianApproval: true, status: "awaiting_approval" });
  });

  it("sends a minor's invite at once when a guardian sends it (their yes)", () => {
    expect(
      ownLoginInvitePlan({ dateOfBirth: aged(13), minAgeSetting: 13, today, by: "guardian" }),
    ).toEqual({ ok: true, needsGuardianApproval: true, status: "sent" });
  });

  it("always lets an adult in, whatever the academy minimum, with no approval", () => {
    expect(
      ownLoginInvitePlan({ dateOfBirth: aged(30), minAgeSetting: 18, today, by: "staff" }),
    ).toEqual({ ok: true, needsGuardianApproval: false, status: "sent" });
    expect(
      ownLoginInvitePlan({ dateOfBirth: "2008-11-30", minAgeSetting: 18, today, by: "staff" }),
    ).toEqual({ ok: true, needsGuardianApproval: false, status: "sent" });
  });

  it("reads the age on the academy's day", () => {
    // 13 tomorrow: still 12 today.
    expect(
      ownLoginInvitePlan({ dateOfBirth: "2013-12-01", minAgeSetting: 13, today, by: "guardian" }),
    ).toEqual({ ok: false, reason: "under_min_age" });
  });
});

describe("re-sharing with a former guardian", () => {
  it("knows its areas", () => {
    expect(GUARDIAN_SHARE_AREAS).toEqual(["payments", "everything"]);
    expect(isGuardianShareArea("payments")).toBe(true);
    expect(isGuardianShareArea("medical")).toBe(false);
    expect(isGuardianShareArea(3)).toBe(false);
  });

  it("maps a choice to the link the guardian holds", () => {
    expect(sharedLinkOf([])).toEqual({ status: "former", shared: [] });
    expect(sharedLinkOf(["payments"])).toEqual({ status: "former", shared: ["payments"] });
    expect(sharedLinkOf(["everything"])).toEqual({ status: "active", shared: ["everything"] });
    expect(sharedLinkOf(["payments", "everything"])).toEqual({
      status: "active",
      shared: ["everything"],
    });
  });
});
