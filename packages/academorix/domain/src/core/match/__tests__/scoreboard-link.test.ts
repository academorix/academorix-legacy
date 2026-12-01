import { describe, expect, it } from "vitest";

import { siteScoresHidden } from "../../site/site-results";
import type { MatchLogEvent } from "../events";
import {
  publicScoreboard,
  SCOREBOARD_TOKEN_RE,
  scoreboardAllowed,
  scoreboardLinkExpiry,
  scoreboardLinkLive,
  scoreboardUrl,
  type PublicScoreboardInput,
} from "../scoreboard-link";

const HOUR = 3_600_000;
const NOW = new Date("2026-11-29T10:00:00.000Z");
const CHILD = "ath_01JCHILD0000000000000000000";

let n = 0;
const ev = (over: Partial<MatchLogEvent>): MatchLogEvent => ({
  id: `mle_${++n}`,
  clientEventId: `c${n}`,
  kind: "note",
  minute: 0,
  period: 1,
  side: null,
  athleteId: null,
  assistAthleteId: null,
  inAthleteId: null,
  outAthleteId: null,
  card: null,
  onPitch: [],
  noteText: null,
  recordedAt: new Date(NOW.getTime() + n * 1000).toISOString(),
  voidedAt: null,
  ...over,
});

const LOG: MatchLogEvent[] = [
  ev({ kind: "kickoff", onPitch: [CHILD] }),
  ev({ kind: "goal", side: "ours", minute: 12, athleteId: CHILD, assistAthleteId: CHILD }),
  ev({ kind: "card", side: "ours", minute: 20, athleteId: CHILD, card: "yellow" }),
  ev({ kind: "injury_flag", minute: 25, athleteId: CHILD }),
  ev({ kind: "substitution", minute: 30, inAthleteId: CHILD, outAthleteId: CHILD }),
  ev({ kind: "note", minute: 31, noteText: "Lina looks tired, press higher" }),
  ev({ kind: "goal", side: "theirs", minute: 40 }),
  ev({ kind: "goal", side: "ours", minute: 44, athleteId: CHILD, voidedAt: NOW.toISOString() }),
  ev({ kind: "period_end", minute: 45 }),
  ev({ kind: "kickoff", minute: 45, period: 2 }),
  ev({ kind: "goal", side: "ours", minute: 50, period: 2, athleteId: CHILD }),
];

const input = (over: Partial<PublicScoreboardInput> = {}): PublicScoreboardInput => ({
  teamName: "U12 Girls",
  opponentName: "Palm Coast Youth",
  showOpponent: false,
  sportKey: "football",
  ageGroup: "U12",
  hideScores: false,
  shownByHand: false,
  startsAt: NOW,
  events: LOG,
  ...over,
});

const rule = (
  ageGroup: string | null,
  over: { hideScores?: boolean; shownByHand?: boolean } = {},
) => ({
  ageGroup,
  hideScores: false,
  shownByHand: false,
  ...over,
});

describe("publicScoreboard", () => {
  it("shows the counts, the phase and goals by side and time; voids left out", () => {
    const v = publicScoreboard(input());
    expect(v).toMatchObject({ ours: 2, theirs: 1, phase: "live", period: 2, minute: 50 });
    expect(v.goals).toEqual([
      { side: "ours", minute: 12, period: 1 },
      { side: "theirs", minute: 40, period: 1 },
      { side: "ours", minute: 50, period: 2 },
    ]);
  });

  it("carries no person: no athlete id, name, card, substitution, injury or note anywhere", () => {
    const text = JSON.stringify(publicScoreboard(input({ showOpponent: true })));
    expect(text).not.toContain(CHILD);
    expect(text).not.toMatch(/ath_|Lina|tired|yellow|injury|substitution|card|note/);
    expect(Object.keys(publicScoreboard(input()).goals[0] ?? {}).sort()).toEqual([
      "minute",
      "period",
      "side",
    ]);
  });

  it("names the other club only when the coach chose to show it", () => {
    expect(publicScoreboard(input()).opponent).toBeNull();
    expect(publicScoreboard(input({ showOpponent: true })).opponent).toBe("Palm Coast Youth");
  });

  it("an under-9 team shows no counts and no goals, whatever happened", () => {
    const v = publicScoreboard(input({ ageGroup: "U8" }));
    expect(v).toMatchObject({ ours: null, theirs: null, scoresHidden: true, goals: [] });
    expect(scoreboardAllowed(rule("U8"))).toBe(false);
    expect(scoreboardAllowed(rule("U12"))).toBe(true);
    // A "show scores" choice by hand never undoes the under-9 rule.
    expect(scoreboardAllowed(rule("U8", { shownByHand: true }))).toBe(false);
    expect(publicScoreboard(input({ ageGroup: "Minis", shownByHand: true })).scoresHidden).toBe(
      true,
    );
  });

  it("an unreadable age group fails closed: no counts unless the academy showed them by hand", () => {
    for (const g of [
      "2019",
      "2018s",
      "Year 3",
      "Lions",
      "Squad B",
      "Development squad",
      "",
      null,
    ]) {
      expect({ g, allowed: scoreboardAllowed(rule(g)) }).toEqual({ g, allowed: false });
      expect({ g, v: publicScoreboard(input({ ageGroup: g })) }).toMatchObject({
        g,
        v: { ours: null, theirs: null, scoresHidden: true, goals: [] },
      });
      expect({ g, allowed: scoreboardAllowed(rule(g, { shownByHand: true })) }).toEqual({
        g,
        allowed: true,
      });
      expect(publicScoreboard(input({ ageGroup: g, shownByHand: true }))).toMatchObject({
        ours: 2,
        theirs: 1,
        scoresHidden: false,
      });
    }
  });

  it("the academy's hide-scores switch hides the counts for any age group, even shown by hand", () => {
    for (const g of ["U12", "Open", "2019"]) {
      expect({ g, allowed: scoreboardAllowed(rule(g, { hideScores: true })) }).toEqual({
        g,
        allowed: false,
      });
      expect(scoreboardAllowed(rule(g, { hideScores: true, shownByHand: true }))).toBe(false);
      expect(publicScoreboard(input({ ageGroup: g, hideScores: true }))).toMatchObject({
        ours: null,
        theirs: null,
        scoresHidden: true,
        goals: [],
      });
    }
  });

  it("the same answer as the website rule for every age group and switch", () => {
    for (const g of ["U8", "U12", "Open", "2019", "Year 3", null])
      for (const hideScores of [false, true])
        for (const shownByHand of [false, true])
          expect(scoreboardAllowed({ ageGroup: g, hideScores, shownByHand })).toBe(
            !siteScoresHidden({ ageGroup: g, hideScores, shownByHand }),
          );
  });

  it("before kickoff: nil-nil and not started", () => {
    expect(publicScoreboard(input({ events: [] }))).toMatchObject({
      ours: 0,
      theirs: 0,
      phase: "not_started",
      goals: [],
    });
  });
});

describe("scoreboardLinkExpiry", () => {
  const match = (endsInHours: number) => ({ endsAt: new Date(NOW.getTime() + endsInHours * HOUR) });

  it("by default lives until three hours after the planned end", () => {
    expect(scoreboardLinkExpiry(NOW, match(2))).toEqual({
      ok: true,
      expiresAt: new Date(NOW.getTime() + 5 * HOUR),
    });
  });

  it("never less than an hour from now, never more than 48 hours", () => {
    expect(scoreboardLinkExpiry(NOW, match(-2.5))).toEqual({
      ok: true,
      expiresAt: new Date(NOW.getTime() + HOUR),
    });
    expect(scoreboardLinkExpiry(NOW, match(100))).toEqual({
      ok: true,
      expiresAt: new Date(NOW.getTime() + 48 * HOUR),
    });
  });

  it("a match over for more than three hours gets no link", () => {
    expect(scoreboardLinkExpiry(NOW, match(-3))).toEqual({ ok: false, reason: "match_over" });
    expect(scoreboardLinkExpiry(NOW, match(-3), 4)).toEqual({ ok: false, reason: "match_over" });
  });

  it("takes whole hours from 1 to 48 when asked", () => {
    expect(scoreboardLinkExpiry(NOW, match(1), 6)).toEqual({
      ok: true,
      expiresAt: new Date(NOW.getTime() + 6 * HOUR),
    });
    for (const bad of [0, 49, 1.5, -1, Number.NaN])
      expect(scoreboardLinkExpiry(NOW, match(1), bad)).toEqual({
        ok: false,
        reason: "ttl_invalid",
      });
  });
});

describe("tokens and liveness", () => {
  it("a token is 43 base64url characters", () => {
    expect(SCOREBOARD_TOKEN_RE.test("a".repeat(43))).toBe(true);
    expect(SCOREBOARD_TOKEN_RE.test("a".repeat(42))).toBe(false);
    expect(SCOREBOARD_TOKEN_RE.test(`${"a".repeat(42)}/`)).toBe(false);
  });

  it("a revoked or expired link is dead", () => {
    const later = new Date(NOW.getTime() + HOUR);
    expect(scoreboardLinkLive({ expiresAt: later, revokedAt: null }, NOW)).toBe(true);
    expect(scoreboardLinkLive({ expiresAt: later, revokedAt: NOW }, NOW)).toBe(false);
    expect(scoreboardLinkLive({ expiresAt: NOW, revokedAt: null }, NOW)).toBe(false);
  });
});

describe("scoreboardUrl", () => {
  it("the landing's /live page in the chosen language, the token in the fragment (ACA-2952 u5)", () => {
    const t = "a".repeat(43);
    expect(scoreboardUrl("https://academorix.com/", t, "en")).toBe(
      `https://academorix.com/live#token=${t}`,
    );
    expect(scoreboardUrl("https://academorix.com", t, "ar")).toBe(
      `https://academorix.com/ar/live#token=${t}`,
    );
    expect(scoreboardUrl("https://academorix.com", t, "ru")).toBe(
      `https://academorix.com/ru/live#token=${t}`,
    );
  });

  it("never puts the token in the path or the query", () => {
    const t = "Ab-_".repeat(10) + "xyz";
    const u = new URL(scoreboardUrl("https://academorix.com", t, "en"));
    expect(u.pathname).toBe("/live");
    expect(u.search).toBe("");
    expect(new URLSearchParams(u.hash.slice(1)).get("token")).toBe(t);
  });
});
