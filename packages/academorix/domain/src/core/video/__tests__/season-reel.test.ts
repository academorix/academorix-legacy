import { describe, expect, it } from "vitest";

import {
  SEASON_REEL_MIN_SESSIONS,
  seasonAwardKind,
  seasonReelAwards,
  seasonReelDecider,
  seasonReelEligibility,
  seasonReelHighlights,
  seasonReelMayDecide,
  seasonReelMoments,
  seasonReelPicture,
  seasonReelRetentionUntil,
  type SeasonReelAward,
  type SeasonReelHighlightSource,
  type SeasonReelMatch,
} from "../season-reel";

const ZAYD = "ath_01JZAYD00000000000000000000";
const OMAR = "ath_01JOMAR00000000000000000000";
const SARA = "ath_01JSARA00000000000000000000";

const match = (id: string, on: string, ours: number, theirs: number, goals: number) =>
  ({
    fixtureId: id,
    startsAt: on,
    opponent: "Seaside Youth",
    ours,
    theirs,
    goals,
  }) satisfies SeasonReelMatch;

const award = (id: string, on: string, kind: "medal" | "badge", name = "Player of the Month") =>
  ({ awardId: id, name, level: null, issuedAt: on, kind }) satisfies SeasonReelAward;

describe("eligibility", () => {
  it("needs twelve attended sessions", () => {
    expect(SEASON_REEL_MIN_SESSIONS).toBe(12);
    expect(seasonReelEligibility(4)).toEqual({ eligible: false, needed: 8 });
    expect(seasonReelEligibility(12)).toEqual({ eligible: true, needed: 0 });
    expect(seasonReelEligibility(38)).toEqual({ eligible: true, needed: 0 });
    expect(seasonReelEligibility(-3)).toEqual({ eligible: false, needed: 12 });
  });
});

describe("best moments (fixed rules, no model)", () => {
  const matches = [
    match("fix_a", "2026-11-07T10:00:00Z", 3, 1, 0),
    match("fix_b", "2026-11-14T10:00:00Z", 4, 2, 3),
    match("fix_c", "2026-10-31T10:00:00Z", 1, 2, 1),
    match("fix_d", "2026-10-24T10:00:00Z", 5, 0, 0),
  ];
  const awards = [
    award("awd_1", "2026-10-21T10:00:00Z", "medal", "Passing goal"),
    award("awd_2", "2026-11-09T10:00:00Z", "badge", "50 sessions"),
    award("awd_3", "2026-10-31T10:00:00Z", "medal", "Player of the Month"),
  ];

  it("goals first (most first), then the biggest wins; at most three, each match once", () => {
    const m = seasonReelMoments(matches, awards);
    expect(m.map((x) => [x.kind, "fixtureId" in x ? x.fixtureId : x.awardId])).toEqual([
      ["goals", "fix_b"],
      ["goals", "fix_c"],
      ["win", "fix_d"],
    ]);
  });

  it("a medal fills a free place (the latest medal, never a badge)", () => {
    const m = seasonReelMoments([match("fix_b", "2026-11-14T10:00:00Z", 4, 2, 3)], awards);
    expect(m.map((x) => x.kind)).toEqual(["goals", "award"]);
    expect(m[1]).toMatchObject({ kind: "award", awardId: "awd_3" });
    expect(seasonReelMoments([], [award("awd_2", "2026-11-09T10:00:00Z", "badge")])).toEqual([]);
  });

  it("the same records give the same moments", () => {
    expect(seasonReelMoments(matches, awards)).toEqual(
      seasonReelMoments(matches.slice().reverse(), awards.slice().reverse()),
    );
  });
});

describe("awards", () => {
  it("counts medals and badges and lists the latest three", () => {
    const x = seasonReelAwards([
      award("awd_1", "2026-10-01T00:00:00Z", "medal"),
      award("awd_2", "2026-10-02T00:00:00Z", "badge"),
      award("awd_3", "2026-10-03T00:00:00Z", "medal"),
      award("awd_4", "2026-10-04T00:00:00Z", "medal"),
    ]);
    expect(x.medals).toBe(3);
    expect(x.badges).toBe(1);
    expect(x.top.map((a) => a.awardId)).toEqual(["awd_4", "awd_3", "awd_2"]);
  });

  it("an automatic grant or a milestone is a badge; one a person gave is a medal", () => {
    expect(seasonAwardKind("player_of_month", false)).toBe("medal");
    expect(seasonAwardKind("custom", true)).toBe("badge");
    expect(seasonAwardKind("milestone", false)).toBe("badge");
  });
});

describe("highlights honour video consent on every read", () => {
  const reel = (id: string, featured: string, visible: string[], on: string) =>
    ({
      reelId: id,
      fixtureId: "fix_x",
      startsAt: on,
      durationMs: 30_000,
      clipCount: 3,
      featuredAthleteId: featured,
      visibleAthleteIds: visible,
    }) satisfies SeasonReelHighlightSource;
  const sources = [
    reel("vhr_1", ZAYD, [], "2026-11-01T00:00:00Z"),
    reel("vhr_2", ZAYD, [OMAR], "2026-11-08T00:00:00Z"),
    reel("vhr_3", OMAR, [], "2026-11-08T00:00:00Z"),
    reel("vhr_4", ZAYD, [SARA], "2026-11-15T00:00:00Z"),
  ];

  it("only the child's own reels, only while the child and everyone visible consent", () => {
    const ids = (c: string[]) =>
      seasonReelHighlights(sources, ZAYD, new Set(c)).map((s) => s.reelId);
    expect(ids([ZAYD, OMAR, SARA])).toEqual(["vhr_4", "vhr_2", "vhr_1"]);
    expect(ids([ZAYD, OMAR])).toEqual(["vhr_2", "vhr_1"]);
    expect(ids([ZAYD])).toEqual(["vhr_1"]);
    expect(ids([OMAR, SARA])).toEqual([]);
  });
});

describe("who decides", () => {
  it("a guardian, or an adult athlete for themself; never a child for themself", () => {
    expect(seasonReelDecider({ isGuardian: true, isSelf: false, age: 9 })).toBe("guardian");
    expect(seasonReelDecider({ isGuardian: false, isSelf: true, age: 19 })).toBe("adult_self");
    expect(seasonReelDecider({ isGuardian: false, isSelf: true, age: 15 })).toBe("minor_self");
    expect(seasonReelDecider({ isGuardian: false, isSelf: false, age: 9 })).toBe("none");
    expect(seasonReelMayDecide("guardian")).toBe(true);
    expect(seasonReelMayDecide("adult_self")).toBe(true);
    expect(seasonReelMayDecide("minor_self")).toBe(false);
    expect(seasonReelMayDecide("none")).toBe(false);
  });
});

describe("the shared picture", () => {
  it("numbers only: no name, team, opponent or place", () => {
    const p = seasonReelPicture({
      academyName: "Elite Sports Academy",
      seasonName: "Autumn 2026",
      sessions: { attended: 38, total: 42, byProgram: [{ label: "U10 Boys", count: 38 }] },
      awards: { medals: 6, badges: 3, top: [award("awd_1", "2026-10-01T00:00:00Z", "medal")] },
    });
    expect(p).toEqual({
      academyName: "Elite Sports Academy",
      seasonName: "Autumn 2026",
      sessions: 38,
      medals: 6,
    });
    expect(JSON.stringify(p)).not.toMatch(/U10|Player of the Month|ath_/);
  });
});

describe("retention", () => {
  it("kept until 60 days after the season ends", () => {
    expect(seasonReelRetentionUntil("2026-12-31").toISOString()).toBe("2027-03-01T23:59:59.000Z");
  });
});
