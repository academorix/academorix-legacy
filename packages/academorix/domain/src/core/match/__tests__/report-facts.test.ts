import { describe, expect, it } from "vitest";

import type { MatchLogEvent } from "../events";
import { halftimeFacts, matchReportFacts, type MatchReportInput } from "../report-facts";

let n = 0;
const ev = (over: Partial<MatchLogEvent>): MatchLogEvent => {
  n += 1;
  return {
    id: `mle_${n}`,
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
    recordedAt: new Date(2026, 10, 12, 10, 0, n).toISOString(),
    voidedAt: null,
    ...over,
  };
};

const [A, B, C, D] = ["ath_a", "ath_b", "ath_c", "ath_d"];
const input = (consented: string[]): MatchReportInput => ({
  teamName: "U10 Lions",
  ours: 2,
  theirs: 1,
  matchLength: 40,
  minute: 40,
  squad: [A, B, C, D],
  names: new Map([
    [A, "Omar"],
    [B, "Lena"],
    [C, "Sami"],
    [D, "Mia"],
  ]),
  consented: new Set(consented),
  events: [
    ev({ kind: "kickoff", onPitch: [A, B, C] }),
    ev({ kind: "goal", side: "ours", minute: 5, athleteId: A, assistAthleteId: B }),
    ev({ kind: "injury_flag", minute: 9, athleteId: C }),
    ev({ kind: "card", minute: 10, athleteId: C, card: "yellow" }),
    ev({ kind: "note", minute: 11, noteText: "Sami limping, ice after" }),
    ev({ kind: "goal", side: "theirs", minute: 12 }),
    ev({ kind: "substitution", minute: 20, outAthleteId: C, inAthleteId: D }),
    ev({ kind: "goal", side: "ours", minute: 30, athleteId: D }),
    ev({ kind: "full_time", minute: 40 }),
  ],
});

describe("match report facts", () => {
  it("never carries an injury, a card, a note or the opponent", () => {
    for (const role of ["coach", "owner"] as const) {
      const text = JSON.stringify(matchReportFacts(role, input([A, B, C, D])));
      expect(text).not.toMatch(/injur|card|yellow|limping|ice after/i);
    }
    const g = JSON.stringify(matchReportFacts("guardian", input([A, B, C, D]), C));
    expect(g).not.toMatch(/injur|card|yellow|limping/i);
    expect(JSON.stringify(halftimeFacts(input([A, B, C, D])))).not.toMatch(/injur|yellow|limping/i);
  });

  it("guardian report: the own consented child only; nobody else is named", () => {
    const f = matchReportFacts("guardian", input([A, B]), A)!;
    expect(f.player).toMatchObject({ firstName: "Omar", goals: 1, started: true, minutes: 40 });
    const text = JSON.stringify(f);
    for (const other of ["Lena", "Sami", "Mia", B, C, D]) expect(text).not.toContain(other);
    // A child without consent gets no report at all.
    expect(matchReportFacts("guardian", input([A]), B)).toBeNull();
    // A child outside the squad neither.
    expect(matchReportFacts("athlete", input(["ath_x"]), "ath_x")).toBeNull();
  });

  it("coach report: children without consent are counts, never names", () => {
    const f = matchReportFacts("coach", input([A]))!;
    const text = JSON.stringify(f);
    expect(text).toContain("Omar");
    for (const other of ["Lena", "Sami", "Mia"]) expect(text).not.toContain(other);
    expect(f.otherPlayers).toBe(3);
  });

  it("owner report: results and fair-minutes compliance as counts, no child", () => {
    const f = matchReportFacts("owner", input([A, B, C, D]))!;
    expect(f).toMatchObject({
      score: { ours: 2, theirs: 1, outcome: "W" },
      fairMinutes: { target: 20, squad: 4 },
    });
    expect(JSON.stringify(f)).not.toMatch(/Omar|Lena|Sami|Mia|ath_/);
  });
});
