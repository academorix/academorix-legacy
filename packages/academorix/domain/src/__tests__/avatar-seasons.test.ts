import { describe, expect, it } from "vitest";

import {
  AVATAR_BADGES,
  AVATAR_BADGES_WIRED,
  AVATAR_SEASON_DEFAULTS,
  AVATAR_SEASON_OPTIONS,
  AVATAR_SEASON_SETTING_DEFAULT,
  HIJRI_DATES,
  activeAvatarSeason,
  avatarSeasonCountry,
  avatarSeasonSetting,
  avatarToday,
  checkAvatarAnniversary,
  checkAvatarSeasonThemes,
  earnedAvatarBadge,
  type AvatarSeasonSetting,
} from "../avatar-seasons";

const DEFAULT = AVATAR_SEASON_SETTING_DEFAULT;
const ALL: AvatarSeasonSetting = {
  enabled: true,
  themes: AVATAR_SEASON_OPTIONS,
  anniversary: "09-15",
};
const on = (today: string, setting = DEFAULT, extra: object = {}) =>
  activeAvatarSeason({ today, setting, country: "AE", seasonStartsOn: "2026-09-01", ...extra });

describe("seasonal themes: the academy's defaults", () => {
  it("is New Year, the national day and the season kick-off, and nothing religious", () => {
    expect(AVATAR_SEASON_DEFAULTS).toEqual(["new-year", "national-day", "season-kickoff"]);
    for (const optIn of ["ramadan", "eid", "halloween", "winter-holidays", "anniversary"])
      expect(AVATAR_SEASON_DEFAULTS).not.toContain(optIn);
  });

  it("shows each default theme inside its window only", () => {
    expect(on("2026-12-28")).toBeNull();
    expect(on("2026-12-29")).toBe("new-year");
    expect(on("2027-01-02")).toBe("new-year");
    expect(on("2027-01-03")).toBeNull();

    expect(on("2026-11-30")).toBeNull();
    expect(on("2026-12-01")).toBe("uae-national-day");
    expect(on("2026-12-03")).toBe("uae-national-day");
    expect(on("2026-12-04")).toBeNull();

    expect(on("2026-08-31")).toBeNull();
    expect(on("2026-09-01")).toBe("season-kickoff");
    expect(on("2026-09-14")).toBe("season-kickoff");
    expect(on("2026-09-15")).toBeNull();
  });

  it("picks the national day by the academy's country", () => {
    expect(on("2026-09-23", DEFAULT, { country: "SA", seasonStartsOn: null })).toBe(
      "saudi-national-day",
    );
    expect(on("2026-09-23", DEFAULT, { country: "AE", seasonStartsOn: null })).toBeNull();
    expect(on("2026-12-02", DEFAULT, { country: "SA" })).toBeNull();
    expect(on("2026-12-02", DEFAULT, { country: "GB" })).toBeNull();
    expect(on("2026-12-02", DEFAULT, { country: null })).toBeNull();
    expect(on("2026-12-02", DEFAULT, { country: "ae" })).toBe("uae-national-day");
  });

  it("keeps religious themes, Halloween and the winter holidays off until turned on", () => {
    for (const day of ["2026-03-01", "2026-03-20", "2026-05-27", "2026-10-31", "2026-12-24"])
      expect(on(day), day).toBeNull();
    expect(on("2026-03-01", ALL)).toBe("ramadan");
    expect(on("2026-03-20", ALL)).toBe("eid");
    expect(on("2026-05-27", ALL)).toBe("eid");
    expect(on("2026-10-31", ALL)).toBe("halloween");
    expect(on("2026-12-24", ALL)).toBe("winter-holidays");
  });
});

describe("seasonal themes: windows and toggles", () => {
  it("reads Ramadan and Eid from the table, not from code", () => {
    const h = HIJRI_DATES[2027]!;
    expect(on(h.ramadan, ALL)).toBe("ramadan");
    expect(on("2027-02-07", ALL)).toBeNull();
    // The last day of Ramadan, then four days of Eid.
    expect(on("2027-03-09", ALL)).toBe("ramadan");
    expect(on(h.eidAlFitr, ALL)).toBe("eid");
    expect(on("2027-03-13", ALL)).toBe("eid");
    expect(on("2027-03-14", ALL)).toBeNull();
    // A year the table does not cover shows nothing rather than a guess.
    expect(on("2035-03-01", ALL, { seasonStartsOn: null })).toBeNull();
    for (const [year, row] of Object.entries(HIJRI_DATES))
      for (const day of Object.values(row)) expect(day.startsWith(year)).toBe(true);
  });

  it("shows the anniversary for three days from the academy's founding day", () => {
    expect(on("2026-09-15", ALL, { seasonStartsOn: null })).toBe("anniversary");
    expect(on("2026-09-17", ALL, { seasonStartsOn: null })).toBe("anniversary");
    expect(on("2026-09-18", ALL, { seasonStartsOn: null })).toBeNull();
    expect(on("2026-09-15", { ...ALL, anniversary: "" }, { seasonStartsOn: null })).toBeNull();
    // A founding day on 31 December runs into the new year.
    const nye = { ...ALL, themes: ["anniversary"], anniversary: "12-31" };
    expect(on("2027-01-02", nye)).toBe("anniversary");
  });

  it("lets the academy switch everything off, or pick which themes apply", () => {
    for (const day of ["2026-12-31", "2026-12-02", "2026-09-05", "2026-03-20"])
      expect(on(day, { ...ALL, enabled: false }), day).toBeNull();
    const onlyKickoff = { enabled: true, themes: ["season-kickoff"] };
    expect(on("2026-12-31", onlyKickoff)).toBeNull();
    expect(on("2026-09-05", onlyKickoff)).toBe("season-kickoff");
    expect(on("2026-09-05", { enabled: true, themes: [] })).toBeNull();
  });

  it("has one order when windows overlap", () => {
    // Winter holidays and New Year do not overlap; Eid wins over everything it meets.
    const eidOnNationalDay = { ...ALL, anniversary: "03-20" };
    expect(on("2026-03-20", eidOnNationalDay)).toBe("eid");
    // The anniversary wins over the kick-off it falls inside.
    expect(on("2026-09-15", ALL, { seasonStartsOn: "2026-09-10" })).toBe("anniversary");
    expect(on("2026-09-12", ALL, { seasonStartsOn: "2026-09-10" })).toBe("season-kickoff");
  });

  it("answers nothing for a date it cannot read", () => {
    for (const bad of ["", "today", "2026-1-1", "31/12/2026"]) expect(on(bad, ALL)).toBeNull();
  });
});

describe("seasonal themes: settings", () => {
  it("reads the setting values without trusting their shape", () => {
    expect(avatarSeasonSetting({})).toEqual(DEFAULT);
    expect(
      avatarSeasonSetting({ enabled: false, themes: ["eid", 3, null], anniversary: "13-40" }),
    ).toEqual({ enabled: false, themes: ["eid"], anniversary: "" });
    expect(avatarSeasonSetting({ anniversary: "09-15" }).anniversary).toBe("09-15");
  });

  it("validates what an academy may save", () => {
    expect(checkAvatarSeasonThemes([...AVATAR_SEASON_OPTIONS])).toBeNull();
    expect(checkAvatarSeasonThemes([])).toBeNull();
    expect(checkAvatarSeasonThemes(["easter"])).not.toBeNull();
    expect(checkAvatarSeasonThemes("eid")).not.toBeNull();
    for (const good of ["", "01-01", "09-15", "12-31"])
      expect(checkAvatarAnniversary(good)).toBeNull();
    for (const bad of ["9-15", "2026-09-15", "13-01", "00-10", "sept", null])
      expect(checkAvatarAnniversary(bad)).not.toBeNull();
  });

  it("finds the country from the regions, then from the currency", () => {
    expect(avatarSeasonCountry({ countries: ["sa", "AE"], currency: "AED" })).toBe("SA");
    expect(avatarSeasonCountry({ countries: [], currency: "AED" })).toBe("AE");
    expect(avatarSeasonCountry({ currency: "SAR" })).toBe("SA");
    expect(avatarSeasonCountry({ currency: "USD" })).toBeNull();
    expect(avatarSeasonCountry({})).toBeNull();
  });
});

describe("badges", () => {
  it("draws six and awards the two that need no awards system", () => {
    expect(AVATAR_BADGES).toHaveLength(6);
    expect(AVATAR_BADGES_WIRED).toEqual(["birthday", "new-joiner"]);
  });

  it("shows the birthday badge on the day, from a date of birth the caller holds", () => {
    expect(earnedAvatarBadge({ today: "2026-11-11", dateOfBirth: "2015-11-11" })).toBe("birthday");
    expect(earnedAvatarBadge({ today: "2026-11-12", dateOfBirth: "2015-11-11" })).toBeNull();
    // No date of birth in the read model = no badge: nothing is inferred.
    expect(earnedAvatarBadge({ today: "2026-11-11" })).toBeNull();
    expect(earnedAvatarBadge({ today: "2026-11-11", dateOfBirth: null })).toBeNull();
    // Not on the day someone is born.
    expect(earnedAvatarBadge({ today: "2026-11-11", dateOfBirth: "2026-11-11" })).toBeNull();
    // 29 February shows on the 28th outside a leap year.
    expect(earnedAvatarBadge({ today: "2027-02-28", dateOfBirth: "2016-02-29" })).toBe("birthday");
    expect(earnedAvatarBadge({ today: "2028-02-28", dateOfBirth: "2016-02-29" })).toBeNull();
    expect(earnedAvatarBadge({ today: "2028-02-29", dateOfBirth: "2016-02-29" })).toBe("birthday");
  });

  it("shows the new-joiner badge for the first 14 days", () => {
    expect(earnedAvatarBadge({ today: "2026-11-11", joinedOn: "2026-11-11" })).toBe("new-joiner");
    expect(earnedAvatarBadge({ today: "2026-11-24", joinedOn: "2026-11-11" })).toBe("new-joiner");
    expect(earnedAvatarBadge({ today: "2026-11-25", joinedOn: "2026-11-11" })).toBeNull();
    expect(earnedAvatarBadge({ today: "2026-11-10", joinedOn: "2026-11-11" })).toBeNull();
    // A birthday in the first fortnight wins.
    expect(
      earnedAvatarBadge({ today: "2026-11-12", joinedOn: "2026-11-11", dateOfBirth: "2014-11-12" }),
    ).toBe("birthday");
  });

  it("reads today in the academy's time zone from an injected instant", () => {
    const now = new Date("2026-12-01T21:30:00Z");
    expect(avatarToday(now, "Asia/Dubai")).toBe("2026-12-02");
    expect(avatarToday(now, "UTC")).toBe("2026-12-01");
    expect(avatarToday(now, "Not/AZone")).toBe("2026-12-01");
    expect(avatarToday(now)).toBe("2026-12-01");
  });
});
