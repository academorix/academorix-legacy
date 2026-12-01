import { describe, expect, it } from "vitest";

import {
  resultsLists,
  siteOutcomeOf,
  siteRecordOf,
  scoresHiddenByAge,
  siteResultsProblems,
  siteScoresHidden,
  siteSeasonName,
  siteSeasonStart,
  underNineAgeGroup,
  underScoreAge,
  type SiteLiveMatch,
  type SiteResultsSection,
} from "../site-results";
import { publicSiteView, siteV2Problems, type SiteDocumentV2 } from "../site-v2";

/*
 * Fixtures and results (decision 06-E): the section's checks, the public view (the academy's
 * choice of teams never leaves), the under-9 rule and the lists the site and the widget draw.
 */

const TEAM_A = "tea_AAAAAAAAAAAA";
const TEAM_B = "tea_BBBBBBBBBBBB";

const section = (over: Partial<SiteResultsSection> = {}): SiteResultsSection => ({
  id: "results",
  kind: "results",
  title: { en: "Recent matches" },
  show: "both",
  weeks: 4,
  items: [{ ref: TEAM_A, label: { en: "Boys football, U10" } }],
  ...over,
});

const doc = (s: SiteResultsSection): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
  design: { preset: "clean", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [{ id: "home", path: "/", title: { en: "Home" }, sections: [s] }],
  seo: {},
});

const match = (over: Partial<SiteLiveMatch>): SiteLiveMatch => ({
  key: "m1",
  team: "k1",
  startsAt: "2026-11-07T09:30",
  home: true,
  opponent: "Palm District Juniors",
  competition: "Winter league",
  round: 5,
  venue: "Downtown Sports Park",
  state: "played",
  score: { us: 3, them: 1 },
  outcome: "won",
  ...over,
});

describe("results section checks", () => {
  it("accepts a complete section", () => {
    expect(siteResultsProblems(section(), "s", { complete: true, defaultLocale: "en" })).toEqual(
      [],
    );
    expect(siteV2Problems(doc(section()), { complete: true })).toEqual([]);
  });

  it("refuses a record that is not a team, a team chosen twice, and words of other kinds", () => {
    const p = siteResultsProblems(
      section({
        items: [
          { ref: "evt_AAAAAAAAAAAA", label: { en: "x" } },
          { ref: TEAM_A, label: { en: "a" } },
          { ref: TEAM_A, label: { en: "a" }, place: { en: "here" } },
        ],
      }),
      "s",
      { complete: false, defaultLocale: "en" },
    );
    expect(p).toContain("s.items[0]: not a record");
    expect(p).toContain("s.items[2]: chosen twice");
    expect(p).toContain("s.items[2].place: not part of a results choice");
  });

  it("asks for a team and a label in the default language before publishing", () => {
    const empty = siteResultsProblems(section({ items: [] }), "s", {
      complete: true,
      defaultLocale: "en",
    });
    expect(empty).toContain("s.items: add an item");
    const unnamed = siteResultsProblems(section({ items: [{ ref: TEAM_B, label: {} }] }), "s", {
      complete: true,
      defaultLocale: "en",
    });
    expect(unnamed).toContain("s.items[0].label: write it in en");
  });

  it("refuses a show or weeks value outside the lists", () => {
    const p = siteResultsProblems(section({ show: "all" as never, weeks: 3 }), "s", {
      complete: false,
      defaultLocale: "en",
    });
    expect(p).toContain("s.show: choose one of played, both, next");
    expect(p).toContain("s.weeks: choose one of 1, 2, 4, 8, 12");
  });

  it("the public view keeps the words and drops the chosen teams", () => {
    const pub = publicSiteView(doc(section()));
    const s = pub.pages[0]!.sections[0]! as unknown as Record<string, unknown>;
    expect(s.kind).toBe("results");
    expect(s.title).toEqual({ en: "Recent matches" });
    expect(s.weeks).toBe(4);
    expect(s).not.toHaveProperty("items");
    expect(JSON.stringify(pub)).not.toContain(TEAM_A);
  });
});

describe("scores and the under-9 rule", () => {
  it("under 9 is U9 and younger; Open and unknown groups are not", () => {
    expect(underScoreAge("U8")).toBe(true);
    expect(underScoreAge("U9")).toBe(true);
    expect(underScoreAge("U10")).toBe(false);
    expect(underScoreAge("Open")).toBe(false);
    expect(underScoreAge(null)).toBe(false);
  });

  it("hidden by the team's own switch or always under 9", () => {
    expect(siteScoresHidden({ hideScores: false, ageGroup: "U8" })).toBe(true);
    expect(siteScoresHidden({ hideScores: true, ageGroup: "U12" })).toBe(true);
    expect(siteScoresHidden({ hideScores: false, ageGroup: "U12" })).toBe(false);
  });

  it.each([
    "U8",
    "u8",
    "U-8",
    "U 8",
    "U.8",
    "U‑8", // a non-breaking hyphen
    "Under 8",
    "under-8",
    "Under 8s",
    "Under-8s",
    "Under 8's",
    "8U",
    "8u",
    "8 & under",
    "8 and under",
    "8 or under",
    "U6",
    "Under 5",
    "Under eight",
    "U7/U8",
    "U8 / U12", // any one marker of 9 or less hides
    "  u 8  ",
    "U٨", // Arabic-Indic digit
    "U۸", // Persian digit
    "تحت ٨",
    "Ｕ８", // full-width
    "Mini",
    "Minis",
    "Mini-Roos",
    "Micro",
    "Tiny Tots",
    "Little Kickers",
    "Kinder",
    "Kindergarten",
  ])("%s is read as an under-9 group", (g) => {
    expect(underNineAgeGroup(g)).toBe("under9");
    expect(underScoreAge(g)).toBe(true);
    expect(scoresHiddenByAge(g, true)).toBe(true); // a hand switch never undoes it
    expect(siteScoresHidden({ hideScores: false, ageGroup: g, shownByHand: true })).toBe(true);
  });

  it.each([
    "U10",
    "u10",
    "U-10",
    "Under 10",
    "Under-12s",
    "10U",
    "12 and under",
    "U١٠",
    "Open",
    "Adults",
    "Men",
    "Seniors",
    "Women's",
  ])("%s is readable and not under 9", (g) => {
    expect(underNineAgeGroup(g)).toBe("ok");
    expect(underScoreAge(g)).toBe(false);
    expect(scoresHiddenByAge(g, false)).toBe(false);
  });

  it("the boundary: U9 stays hidden as before, U10 does not (Under 10 is the same group as U10)", () => {
    expect(underScoreAge("U9")).toBe(true);
    expect(underScoreAge("Under 9")).toBe(true);
    expect(underScoreAge("U10")).toBe(false);
    expect(underScoreAge("Under 10")).toBe(false);
  });

  it.each([
    null,
    undefined,
    "",
    "   ",
    "Academy",
    "Juniors",
    "Blue team",
    "8",
    "Group A",
    "Year 3",
    "U2012",
  ])("%j cannot be read: scores hidden unless the academy shows them by hand", (g) => {
    expect(underNineAgeGroup(g)).toBe("unknown");
    expect(underScoreAge(g)).toBe(false);
    expect(scoresHiddenByAge(g, false)).toBe(true);
    expect(siteScoresHidden({ hideScores: false, ageGroup: g })).toBe(true);
    // The academy's own "show scores" choice wins over an unreadable group...
    expect(scoresHiddenByAge(g, true)).toBe(false);
    expect(siteScoresHidden({ hideScores: false, ageGroup: g, shownByHand: true })).toBe(false);
    // ...but not over the team's own hide switch.
    expect(siteScoresHidden({ hideScores: true, ageGroup: g, shownByHand: true })).toBe(true);
  });

  it("outcome and record from our side; the record has no outcomes while hidden", () => {
    expect(siteOutcomeOf({ us: 0, them: 1 })).toBe("lost");
    expect(siteOutcomeOf({ us: 2, them: 2 })).toBe("drew");
    const ms = [
      match({ outcome: "won" }),
      match({ outcome: "drew" }),
      match({ state: "next", score: null, outcome: null }),
    ];
    expect(siteRecordOf(ms, false)).toEqual({ played: 2, won: 1, drew: 1, lost: 0 });
    expect(siteRecordOf(ms, true)).toEqual({ played: 2, won: null, drew: null, lost: null });
  });

  it("seasons start on 1 August", () => {
    expect(siteSeasonStart("2026-11-15")).toBe("2026-08-01");
    expect(siteSeasonStart("2027-03-01")).toBe("2026-08-01");
    expect(siteSeasonName("2026-11-15")).toBe("2026/27");
  });
});

describe("results lists", () => {
  const data = {
    matches: [
      match({ key: "old", startsAt: "2026-09-01T09:00" }),
      match({ key: "p1", startsAt: "2026-11-07T09:30" }),
      match({ key: "p2", team: "k2", startsAt: "2026-11-08T17:00" }),
      match({ key: "n1", state: "next", startsAt: "2026-11-21T09:30", score: null, outcome: null }),
      match({ key: "n2", state: "next", startsAt: "2026-11-28T09:30", score: null, outcome: null }),
      match({
        key: "pp",
        state: "postponed",
        startsAt: "2026-11-22T09:00",
        score: null,
        outcome: null,
      }),
    ],
  };

  it("played newest first within the weeks, next one per team plus postponed", () => {
    const r = resultsLists(data, { today: "2026-11-15", weeks: 4, team: null, show: "both" });
    expect(r.played.map((m) => m.key)).toEqual(["p2", "p1"]);
    expect(r.next.map((m) => m.key)).toEqual(["n1", "pp"]);
  });

  it("one team: its whole season and every coming fixture", () => {
    const r = resultsLists(data, { today: "2026-11-15", weeks: 4, team: "k1", show: "both" });
    expect(r.played.map((m) => m.key)).toEqual(["p1", "old"]);
    expect(r.next.map((m) => m.key)).toEqual(["n1", "pp", "n2"]);
  });

  it("show limits the lists", () => {
    expect(
      resultsLists(data, { today: "2026-11-15", weeks: 4, team: null, show: "next" }).played,
    ).toEqual([]);
    expect(
      resultsLists(data, { today: "2026-11-15", weeks: 4, team: null, show: "played" }).next,
    ).toEqual([]);
  });
});
