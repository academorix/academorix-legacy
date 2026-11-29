import { describe, expect, it } from "vitest";

import {
  computeGalaStandings,
  computeStandings,
  drawGroups,
  galaPlacings,
  groupForLateEntry,
  knockoutFirstRound,
  matchResultFor,
  nextKnockoutPairings,
  roundLabel,
  roundRobin,
  seedOrder,
  sport,
  validateCompetitionDraft,
  validateResult,
  validateScorers,
  type FixtureResult,
  type Id,
  type StandingFixture,
} from "../index";

const E = (id: string) => id as Id<"competitionEntry">;
const score = (
  home: number,
  away: number,
  decider: { home: number; away: number } | null = null,
): FixtureResult => ({
  kind: "score",
  home,
  away,
  decider,
});
let day = 1;
const fx = (h: string, a: string, r: FixtureResult | null): StandingFixture => ({
  homeEntryId: E(h),
  awayEntryId: E(a),
  status: r ? "completed" : "scheduled",
  result: r,
  startsAt: `2026-09-${String(day++).padStart(2, "0")}T09:00:00Z`,
});
const entries = ["A", "B", "C", "D"].map((n) => ({ id: E(`cen_${n}`), name: `Team ${n}` }));

describe("round robin and knockout", () => {
  it("pairs every entry with every other exactly once per leg", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const single = roundRobin(ids);
    expect(new Set(single.map((p) => p.round)).size).toBe(5);
    const pairs = single.map((p) => [p.home, p.away].sort().join("-"));
    expect(new Set(pairs).size).toBe(15);
    // Everyone plays once per round.
    for (let r = 1; r <= 5; r++) {
      const inRound = single.filter((p) => p.round === r).flatMap((p) => [p.home, p.away]);
      expect(new Set(inRound).size).toBe(6);
    }
    const double = roundRobin(ids, { double: true });
    expect(double).toHaveLength(30);
    // Home/away swap in the second leg.
    const first = double[0]!;
    expect(
      double.find(
        (p) => p.round === first.round + 5 && p.home === first.away && p.away === first.home,
      ),
    ).toBeTruthy();
  });

  it("gives a bye each round to an odd count", () => {
    const rr = roundRobin(["a", "b", "c"]);
    expect(rr.filter((p) => p.away === null)).toHaveLength(3);
    expect(rr.filter((p) => p.away !== null)).toHaveLength(3);
  });

  it("seeds a knockout with byes to the top seeds", () => {
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    const first = knockoutFirstRound(["s1", "s2", "s3", "s4", "s5", "s6"]);
    expect(first).toHaveLength(4);
    expect(
      first
        .filter((p) => p.away === null)
        .map((p) => p.home)
        .sort(),
    ).toEqual(["s1", "s2"]);
    expect(roundLabel("cup", 3, 3)).toBe("Final");
    expect(roundLabel("cup", 2, 3)).toBe("Semi-finals");
    expect(roundLabel("cup", 1, 4)).toBe("Round of 16");
    expect(roundLabel("league", 4, 10)).toBe("Matchday 4");
  });

  it("advances winners, including by penalties and byes, once a round is decided", () => {
    const r1 = [
      { homeEntryId: E("a"), awayEntryId: null, status: "scheduled" as const, result: null },
      {
        homeEntryId: E("b"),
        awayEntryId: E("c"),
        status: "completed" as const,
        result: score(1, 1, { home: 3, away: 4 }),
      },
    ];
    expect(nextKnockoutPairings(r1, 1)).toEqual([{ round: 2, home: "a", away: "c" }]);
    expect(
      nextKnockoutPairings([r1[1]!, { ...r1[1]!, status: "scheduled" as const, result: null }], 1),
    ).toBeNull();
  });
});

describe("results", () => {
  const football = sport("football").competition;
  const basketball = sport("basketball").competition;
  const tennis = sport("tennis").competition;

  it("allows league draws in football, needs a winner in a cup", () => {
    expect(validateResult(football, "league", score(1, 1))).toBeNull();
    expect(validateResult(football, "cup", score(1, 1))).toMatch(/Penalties/);
    expect(validateResult(football, "cup", score(1, 1, { home: 4, away: 3 }))).toBeNull();
    expect(validateResult(football, "league", score(2, 1, { home: 4, away: 3 }))).toMatch(/level/);
    expect(validateResult(football, "league", score(-1, 1))).toMatch(/whole/);
  });

  it("has no draws in basketball", () => {
    expect(validateResult(basketball, "league", score(60, 60))).toMatch(/no draws/);
    expect(validateResult(basketball, "league", score(61, 60))).toBeNull();
  });

  it("validates tennis sets", () => {
    const sets = (...s: [number, number][]): FixtureResult => ({
      kind: "sets",
      sets: s.map(([home, away]) => ({ home, away })),
    });
    expect(validateResult(tennis, "tournament", sets([6, 4], [7, 5]))).toBeNull();
    expect(validateResult(tennis, "tournament", sets([6, 4], [3, 6], [7, 6]))).toBeNull();
    expect(validateResult(tennis, "tournament", sets([6, 5], [6, 4]))).toMatch(/set is/);
    expect(validateResult(tennis, "tournament", sets([6, 4], [6, 4], [4, 6]))).toMatch(
      /after the match/,
    );
    expect(validateResult(tennis, "tournament", sets([6, 4], [4, 6]))).toMatch(/winner/);
  });

  it("checks scorers against the score", () => {
    const a = "ath_1" as Id<"athlete">;
    const b = "ath_2" as Id<"athlete">;
    expect(
      validateScorers(
        [
          { athleteId: a, count: 2 },
          { athleteId: b, count: 1 },
        ],
        3,
      ),
    ).toBeNull();
    expect(
      validateScorers(
        [
          { athleteId: a, count: 3 },
          { athleteId: b, count: 1 },
        ],
        3,
      ),
    ).toMatch(/add up/);
    expect(
      validateScorers(
        [
          { athleteId: a, count: 1 },
          { athleteId: a, count: 1 },
        ],
        3,
      ),
    ).toMatch(/once/);
  });

  it("maps a fixture result to our side of the schedule event", () => {
    expect(matchResultFor(score(2, 1), true)).toEqual({ ours: 2, theirs: 1, outcome: "win" });
    expect(matchResultFor(score(2, 1), false)).toEqual({ ours: 1, theirs: 2, outcome: "loss" });
    expect(matchResultFor(score(1, 1, { home: 5, away: 4 }), false)?.outcome).toBe("loss");
  });

  it("validates a competition draft against the sport", () => {
    const errors = validateCompetitionDraft(
      {
        name: "",
        format: "gala",
        sportKey: "football",
        startsOn: "2026-10-01",
        endsOn: "2026-09-01",
        entries: [{ name: "A", teamId: null }],
      },
      football,
    );
    expect(Object.keys(errors).sort()).toEqual([
      "endsOn",
      "entries",
      "format",
      "galaEvents",
      "name",
    ]);
  });

  it("draws a tournament's groups in snake order", () => {
    expect(drawGroups(8, 2)).toEqual(["A", "B", "B", "A", "A", "B", "B", "A"]);
    expect(drawGroups(7, 3)).toEqual(["A", "B", "C", "C", "B", "A", "A"]);
    expect(drawGroups(4, 1)).toEqual([null, null, null, null]);
    expect(drawGroups(2, 0)).toEqual([null, null]);
  });

  it("puts a late entry in the smallest group", () => {
    expect(groupForLateEntry(["A", "B", "A", "B", "A"])).toBe("B");
    expect(groupForLateEntry(["A", "B"])).toBe("A");
    expect(groupForLateEntry([null, null])).toBeNull();
  });

  it("validates the group count", () => {
    const entriesInner = ["A", "B", "C", "D", "E"].map((name) => ({ name, teamId: "t" }));
    const draft = {
      name: "Cup",
      format: "tournament" as const,
      sportKey: "football" as const,
      startsOn: "2026-10-01",
      endsOn: null,
      entries: entriesInner,
    };
    const v = (groups: number, format: "tournament" | "league" = "tournament") =>
      validateCompetitionDraft({ ...draft, format, groups }, football).groups;
    expect(v(2)).toBeUndefined();
    expect(v(1)).toBeUndefined();
    expect(v(3)).toBe("Each group needs at least two teams");
    expect(v(9)).toBe("A group stage has 2–8 groups");
    expect(v(2, "league")).toBe("Only a tournament has a group stage");
  });
});

describe("standings", () => {
  it("applies football's 3-1-0 and goal difference", () => {
    day = 1;
    const table = computeStandings(
      entries,
      [
        fx("cen_A", "cen_B", score(2, 0)),
        fx("cen_C", "cen_D", score(1, 1)),
        fx("cen_A", "cen_C", score(0, 1)),
        fx("cen_B", "cen_D", score(3, 0)),
        fx("cen_D", "cen_A", null),
      ],
      sport("football").competition,
    );
    expect(table.map((r) => [r.entryId, r.points, r.diff])).toEqual([
      ["cen_C", 4, 1],
      ["cen_B", 3, 1],
      ["cen_A", 3, 1],
      ["cen_D", 1, -3],
    ]);
    // A and B are level on points and difference; B scored more (3 v 2).
    const a = table.find((r) => r.entryId === "cen_A")!;
    expect(a.played).toBe(2);
    expect(a.form).toEqual(["W", "L"]);
  });

  it("breaks a tie by goals scored, then head-to-head", () => {
    day = 1;
    const t = computeStandings(
      entries.slice(0, 3),
      [
        fx("cen_A", "cen_B", score(1, 0)),
        fx("cen_B", "cen_C", score(1, 0)),
        fx("cen_C", "cen_A", score(1, 0)),
      ],
      sport("football").competition,
    );
    // All 3 pts, 0 GD, 1 GF, head-to-head circular → shared position.
    expect(t.every((r) => r.position === 1 && r.tied)).toBe(true);
    day = 1;
    const h2h = computeStandings(
      entries.slice(0, 2).concat(entries[2]!),
      [
        fx("cen_A", "cen_B", score(2, 1)),
        fx("cen_A", "cen_C", score(0, 1)),
        fx("cen_B", "cen_C", score(2, 1)),
      ],
      sport("football").competition,
    );
    // A: W L → 3 pts, GD 0, GF 2; B: L W → 3, GD 0, GF 3; C: W L → 3, GD 0, GF 2.
    // B leads on goals scored; A and C tie on GF → head-to-head: C beat A.
    expect(h2h.map((r) => r.entryId)).toEqual(["cen_B", "cen_C", "cen_A"]);
    expect(h2h.map((r) => r.position)).toEqual([1, 2, 3]);
  });

  it("uses basketball's 2-for-a-win, 1-for-a-loss", () => {
    day = 1;
    const t = computeStandings(
      entries.slice(0, 2),
      [fx("cen_A", "cen_B", score(70, 64))],
      sport("basketball").competition,
    );
    expect(t.map((r) => r.points)).toEqual([2, 1]);
  });

  it("counts a penalty-decided league draw as a draw where the sport has draws", () => {
    day = 1;
    const t = computeStandings(
      entries.slice(0, 2),
      [fx("cen_A", "cen_B", score(1, 1, { home: 5, away: 4 }))],
      sport("football").competition,
    );
    expect(t.map((r) => r.points)).toEqual([1, 1]);
  });

  it("ranks tennis by wins, then sets and games ratio", () => {
    day = 1;
    const sets = (...s: [number, number][]): FixtureResult => ({
      kind: "sets",
      sets: s.map(([home, away]) => ({ home, away })),
    });
    const t = computeStandings(
      entries.slice(0, 3),
      [
        fx("cen_A", "cen_B", sets([6, 4], [6, 4])),
        fx("cen_B", "cen_C", sets([6, 0], [6, 0])),
        fx("cen_C", "cen_A", sets([6, 4], [4, 6], [6, 4])),
      ],
      sport("tennis").competition,
    );
    // Each has 1 win. Head-to-head is circular; sets ratio: A 3/2, B 2/2, C 2/3.
    expect(t.map((r) => r.entryId)).toEqual(["cen_A", "cen_B", "cen_C"]);
    expect(t[0]!.points).toBe(1);
  });

  it("scores a gala by placing points, ties sharing", () => {
    const swims = [
      { eventKey: "50_free", entryId: E("cen_A"), athleteId: null, swimmerName: "a1", timeS: 30.1 },
      { eventKey: "50_free", entryId: E("cen_B"), athleteId: null, swimmerName: "b1", timeS: 30.1 },
      { eventKey: "50_free", entryId: E("cen_C"), athleteId: null, swimmerName: "c1", timeS: 31 },
      { eventKey: "50_free", entryId: E("cen_C"), athleteId: null, swimmerName: "c2", timeS: null },
      { eventKey: "50_back", entryId: E("cen_C"), athleteId: null, swimmerName: "c1", timeS: 35 },
      { eventKey: "50_back", entryId: E("cen_A"), athleteId: null, swimmerName: "a1", timeS: 36 },
    ];
    const cfg = sport("swimming").competition;
    const placings = galaPlacings(swims, cfg.placingPoints);
    expect(
      placings
        .filter((p) => p.eventKey === "50_free")
        .map((p) => [p.swimmerName, p.place, p.points]),
    ).toEqual([
      ["a1", 1, 8],
      ["b1", 1, 8],
      ["c1", 3, 6],
      ["c2", null, 0],
    ]);
    const table = computeGalaStandings(entries.slice(0, 3), swims, cfg);
    // A 8+7 = 15, C 6+9 = 15 → first places: C 1 (back), A 1 (free, shared) → still tied; B 8.
    expect(table.map((r) => [r.entryId, r.points, r.position])).toEqual([
      ["cen_A", 15, 1],
      ["cen_C", 15, 1],
      ["cen_B", 8, 3],
    ]);
  });
});
