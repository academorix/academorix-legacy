import { describe, expect, it } from "vitest";

import { SITE_TEAM_DEFAULTS, siteTeamEffective, siteTeamsEqual } from "../site-teams";

describe("siteTeamEffective", () => {
  const on = SITE_TEAM_DEFAULTS;
  it("shows a chosen team with everything on once the coach said yes", () => {
    expect(siteTeamEffective(on, { ageGroup: "U10", chosen: true, coachAnswer: "yes" })).toEqual({
      onSite: true,
      showCoach: true,
      showTimetable: true,
      showResults: true,
    });
  });

  it("never shows a coach who has not said yes, however the switch stands", () => {
    for (const coachAnswer of ["waiting", "no", null] as const)
      expect(siteTeamEffective(on, { ageGroup: "U10", chosen: true, coachAnswer }).showCoach).toBe(
        false,
      );
  });

  it("never shows results for an under-9 group", () => {
    expect(
      siteTeamEffective(on, { ageGroup: "U8", chosen: true, coachAnswer: "yes" }).showResults,
    ).toBe(false);
    expect(
      siteTeamEffective(on, { ageGroup: "U10", chosen: true, coachAnswer: "yes" }).showResults,
    ).toBe(true);
  });

  it("a team that is off, or not chosen in a section, shows nothing", () => {
    const off = { ...on, onSite: false };
    expect(siteTeamEffective(off, { ageGroup: "U12", chosen: true, coachAnswer: "yes" })).toEqual({
      onSite: false,
      showCoach: false,
      showTimetable: false,
      showResults: false,
    });
    expect(
      siteTeamEffective(on, { ageGroup: "U12", chosen: false, coachAnswer: "yes" }).onSite,
    ).toBe(false);
  });

  it("compares switch sets", () => {
    expect(siteTeamsEqual(on, { ...on })).toBe(true);
    expect(siteTeamsEqual(on, { ...on, showCoach: false })).toBe(false);
  });
});
