import { describe, expect, it } from "vitest";

import { feeLateOf, nextSessionOf, type TeamNextSession } from "../functions/list-extras.function";

/*
 * ACA-2678: the athletes list's "Next session" column and "N days late" chip are pure joins over
 * what scheduling and commerce answered. Money is integer minor units, the earliest start wins,
 * and a team with no session or a family with nothing late shows nothing.
 */

const session = (teamId: string, startsAt: string, title = "Training"): TeamNextSession => ({
  teamId,
  eventId: `evt_${teamId}`,
  title,
  kind: "training",
  startsAt,
});

describe("nextSessionOf", () => {
  const teams = [
    { id: "team_u10", name: "U10 Falcons" },
    { id: "team_u12", name: "U12 Hawks" },
  ];

  it("is null when none of the athlete's teams has an upcoming session", () => {
    expect(nextSessionOf(teams, new Map())).toBeNull();
    expect(
      nextSessionOf([], new Map([["team_u10", session("team_u10", "2026-12-03T15:00:00Z")]])),
    ).toBeNull();
  });

  it("takes the earliest start across the athlete's teams and names that team", () => {
    const by = new Map([
      ["team_u10", session("team_u10", "2026-12-05T15:00:00.000Z", "Friday match")],
      ["team_u12", session("team_u12", "2026-12-03T15:00:00.000Z")],
    ]);
    expect(nextSessionOf(teams, by)).toEqual({
      eventId: "evt_team_u12",
      title: "Training",
      kind: "training",
      startsAt: "2026-12-03T15:00:00.000Z",
      teamName: "U12 Hawks",
    });
  });

  it("ignores another athlete's team and keeps the row's team order on equal starts", () => {
    const by = new Map([
      ["team_other", session("team_other", "2026-12-02T09:00:00.000Z")],
      ["team_u10", session("team_u10", "2026-12-03T15:00:00.000Z")],
      ["team_u12", session("team_u12", "2026-12-03T15:00:00.000Z")],
    ]);
    expect(nextSessionOf(teams, by)?.teamName).toBe("U10 Falcons");
  });
});

describe("feeLateOf", () => {
  it("is null when nothing is late", () => {
    expect(feeLateOf(null)).toBeNull();
    expect(feeLateOf(undefined)).toBeNull();
    expect(
      feeLateOf({ daysLate: 0, oldestDueOn: "2026-12-02", overdueMinor: 500, currency: "AED" }),
    ).toBeNull();
    expect(
      feeLateOf({ daysLate: 3, oldestDueOn: "2026-11-29", overdueMinor: 0, currency: "AED" }),
    ).toBeNull();
  });

  it("carries the days and the late total as integer minor units", () => {
    expect(
      feeLateOf({ daysLate: 12, oldestDueOn: "2026-11-20", overdueMinor: 15_050, currency: "AED" }),
    ).toEqual({
      daysLate: 12,
      oldestDueOn: "2026-11-20",
      amount: { amountMinor: 15_050, currency: "AED" },
    });
  });
});
