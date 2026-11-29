import { describe, expect, it } from "vitest";

import type { Id } from "../../core/ids";
import { SPORTS, sport, type ScoringType } from "../../sports/sports";
import { validateLineup, validateResultInput } from "../../squads/matches";
import type { FixtureResult } from "../results";
import { judgeScore, scoringStrategy, type CompetitorMark } from "../scoring";
import { computeCompetitorStandings } from "../standings";

const E = (id: string) => id as Id<"competitionEntry">;
const score = (home: number, away: number): FixtureResult => ({
  kind: "score",
  home,
  away,
  decider: null,
});
const sets = (...s: [number, number][]): FixtureResult => ({
  kind: "sets",
  sets: s.map(([home, away]) => ({ home, away })),
});
const mark = (entry: string, name: string, m: number | null, eventKey = "e1"): CompetitorMark => ({
  eventKey,
  entryId: E(entry),
  athleteId: null,
  name,
  mark: m,
});
const leaguePoints = { points: { win: 3, draw: 1, loss: 0 }, knockoutDecider: "Penalties" };
const placing = [9, 7, 6, 5];

describe("scoring strategies (one per ScoringType)", () => {
  it("every sport's scoring records the shape its competition config expects", () => {
    for (const s of Object.values(SPORTS))
      expect(scoringStrategy(s.scoring).result, s.key).toBe(s.competition.result);
  });

  it("GOALS — score result, draws count, home win earns the win points", () => {
    const g = scoringStrategy("GOALS");
    expect(g.validateResult(leaguePoints, "league", score(2, 1))).toBeNull();
    expect(g.validateResult(leaguePoints, "league", sets([6, 4], [6, 4]))).toMatch(/match/);
    expect(g.outcome(score(2, 1))).toBe("home");
    expect(g.standingsPoints(score(1, 1), leaguePoints.points)).toEqual({
      draw: true,
      winner: null,
      home: 1,
      away: 1,
    });
    expect(g.rankCompetitors([mark("a", "x", 1)], placing)).toEqual([]);
  });

  it("POINTS — no-draw sports refuse a level score", () => {
    const p = scoringStrategy("POINTS");
    const fiba = { points: { win: 2, draw: null, loss: 1 }, knockoutDecider: null };
    expect(p.validateResult(fiba, "league", score(60, 60))).toMatch(/no draws/);
    expect(p.standingsPoints(score(61, 60), fiba.points)).toEqual({
      draw: false,
      winner: "home",
      home: 2,
      away: 1,
    });
  });

  it("SETS — validates tennis sets and the winner is the side with more sets", () => {
    const s = scoringStrategy("SETS");
    const tennis = { points: { win: 1, draw: null, loss: 0 }, knockoutDecider: null };
    expect(s.validateResult(tennis, "tournament", sets([6, 4], [3, 6], [7, 6]))).toBeNull();
    expect(s.validateResult(tennis, "tournament", score(2, 1))).toMatch(/match/);
    expect(s.outcome(sets([4, 6], [6, 3], [2, 6]))).toBe("away");
    expect(s.validateMark(10)).toMatch(/two sides/);
  });

  it("BELT — bouts are scored, a level knockout bout needs the judges' decision", () => {
    const b = scoringStrategy("BELT");
    const karate = sport("karate").competition;
    expect(b.validateResult(karate, "cup", score(3, 3))).toMatch(/Hantei/);
    expect(b.validateResult(karate, "tournament", score(4, 2))).toBeNull();
  });

  it("TIME — fastest first, refuses fixture results and zero times", () => {
    const t = scoringStrategy("TIME");
    expect(t.validateResult(leaguePoints, "gala", score(1, 0))).toMatch(/swim times/);
    expect(t.validateMark(0)).toMatch(/seconds/);
    expect(t.validateMark(null)).toBeNull();
    const placed = t.rankCompetitors(
      [mark("a", "a1", 31.2), mark("b", "b1", 30.5), mark("c", "c1", null)],
      placing,
    );
    expect(placed.map((p) => [p.name, p.place, p.points])).toEqual([
      ["b1", 1, 9],
      ["a1", 2, 7],
      ["c1", null, 0],
    ]);
  });

  it("DISTANCE — longest first, ties share and split the points", () => {
    const d = scoringStrategy("DISTANCE");
    expect(d.outcome(score(1, 0))).toBeNull();
    const placed = d.rankCompetitors(
      [mark("a", "a1", 5.12), mark("b", "b1", 5.4), mark("c", "c1", 5.12)],
      placing,
    );
    expect(placed.map((p) => [p.name, p.place, p.points])).toEqual([
      ["b1", 1, 9],
      ["a1", 2, 6.5],
      ["c1", 2, 6.5],
    ]);
  });

  it("HEIGHT — highest first and refuses a non-positive height", () => {
    const h = scoringStrategy("HEIGHT");
    expect(h.validateMark(-1)).toMatch(/metres/);
    expect(h.validateMark(1.85)).toBeNull();
    const placed = h.rankCompetitors([mark("a", "a1", 1.6), mark("b", "b1", 1.75)], placing);
    expect(placed.map((p) => [p.name, p.place])).toEqual([
      ["b1", 1],
      ["a1", 2],
    ]);
  });

  it("APPARATUS — judged scores rank highest first; a 0 is a real score", () => {
    const a = scoringStrategy("APPARATUS");
    expect(a.validateMark(0)).toBeNull();
    expect(a.validateMark(31)).toMatch(/0 to 30/);
    // Five judges: drop 7.0 and 9.0, average 8.0 + difficulty 4.2.
    expect(judgeScore([7, 8, 8, 8, 9], 4.2)).toBe(12.2);
    // Three judges: nothing dropped.
    expect(judgeScore([8, 8.5, 9])).toBe(8.5);
    expect(judgeScore([])).toBeNull();
    expect(judgeScore([11])).toBeNull();
    const placed = a.rankCompetitors([mark("a", "a1", 12.2), mark("b", "b1", 12.9)], placing);
    expect(placed.map((p) => p.name)).toEqual(["b1", "a1"]);
  });

  it("every ScoringType has a strategy whose type matches", () => {
    const all: ScoringType[] = [
      "GOALS",
      "POINTS",
      "SETS",
      "TIME",
      "BELT",
      "DISTANCE",
      "HEIGHT",
      "APPARATUS",
    ];
    for (const t of all) expect(scoringStrategy(t).type).toBe(t);
  });
});

describe("computeCompetitorStandings", () => {
  it("sums placing points per entry across events by the scoring type", () => {
    const entries = [
      { id: E("a"), name: "Alpha" },
      { id: E("b"), name: "Beta" },
    ];
    const marks = [
      mark("a", "a1", 6.1, "long_jump"),
      mark("b", "b1", 5.9, "long_jump"),
      mark("a", "a1", 1.5, "high_jump"),
      mark("b", "b1", 1.6, "high_jump"),
      mark("b", "b2", 1.55, "high_jump"),
    ];
    const table = computeCompetitorStandings(
      entries,
      marks,
      { placingPoints: placing, tieBreakers: ["points", "first_places"] },
      "DISTANCE",
    );
    // long jump: A 9, B 7; high jump: B 9 + 7, A 6 → B 23, A 15.
    expect(table.map((r) => [r.entryId, r.points, r.firstPlaces, r.position])).toEqual([
      ["b", 23, 1, 1],
      ["a", 15, 1, 2],
    ]);
  });
});

describe("validateResultInput reads the sport's scoring", () => {
  it("accepts a karate bout score and refuses one for an individual sport", () => {
    expect(validateResultInput("karate", { kind: "score", home: 3, away: 1 })).toEqual({
      ok: true,
    });
    expect(validateResultInput("swimming", { kind: "score", home: 0, away: 0 })).toMatchObject({
      ok: false,
    });
    expect(validateResultInput("tennis", { kind: "sets", sets: [] })).toEqual({
      ok: false,
      reason: "Enter at least one set",
    });
  });
});

describe("validateLineup reads the sport's team size", () => {
  const ids = Array.from({ length: 7 }, (_, i) => `ath_${i}` as Id<"athlete">);
  it("expects sport(key).teamSize starters and skips the check when it is null", () => {
    expect(validateLineup("volleyball", ids.slice(0, 6), [], ids)).toEqual({ ok: true });
    expect(validateLineup("handball", ids.slice(0, 6), [], ids)).toEqual({
      ok: false,
      reasons: [`Expected ${sport("handball").teamSize} starters, got 6`],
    });
    expect(validateLineup("swimming", ids.slice(0, 1), [], ids)).toEqual({ ok: true });
  });
});
