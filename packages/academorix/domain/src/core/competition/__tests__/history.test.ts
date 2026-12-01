import { describe, expect, it } from "vitest";

import { competitionRecord, competitionRecords } from "../history";

describe("competition history", () => {
  it("counts our outcomes and ignores unplayed fixtures", () => {
    expect(
      competitionRecord([
        { outcome: "win" },
        { outcome: "win" },
        { outcome: "draw" },
        { outcome: "loss" },
        { outcome: null },
      ]),
    ).toEqual({ played: 4, wins: 2, draws: 1, losses: 1, winPct: 50 });
  });

  it("has no win rate before a result", () => {
    expect(competitionRecord([]).winPct).toBeNull();
  });

  it("groups by competition and totals", () => {
    const r = competitionRecords([
      { competitionId: "a", outcome: "win" },
      { competitionId: "b", outcome: "loss" },
      { competitionId: "a", outcome: "draw" },
    ]);
    expect(r.byCompetition.get("a")).toMatchObject({ played: 2, wins: 1, draws: 1 });
    expect(r.byCompetition.get("b")).toMatchObject({ played: 1, losses: 1, winPct: 0 });
    expect(r.total).toMatchObject({ played: 3, winPct: 33 });
  });
});
