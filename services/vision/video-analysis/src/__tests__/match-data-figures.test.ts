import { describe, expect, it } from "vitest";

import {
  passNetwork,
  teamFigures,
  type CountedEvent,
  type NetworkEvent,
} from "../modules/video_analysis/functions/match-data-figures";

/*
 * Us against them and the pass network (ACA-2829), from stored events. Opponents are counts with no
 * track; the network is completed passes between two of our tracks. No database.
 */

const ev = (over: Partial<CountedEvent> & Pick<CountedEvent, "kind">): CountedEvent => ({
  source: "detected",
  confidence: 0.8,
  ...over,
});

describe("teamFigures", () => {
  const events: CountedEvent[] = [
    ev({ kind: "pass", side: "home", period: 1, outcome: "complete" }),
    ev({ kind: "pass", side: "home", period: 1, outcome: "complete" }),
    ev({ kind: "pass", side: "home", period: 2, outcome: "incomplete" }),
    ev({ kind: "pass", side: "away", period: 1, outcome: "complete" }),
    ev({ kind: "shot", side: "home", period: 2 }),
    ev({ kind: "shot", side: "away", period: 2 }),
    ev({ kind: "press", side: "away", period: 1, confidence: 0.5 }),
    ev({ kind: "set_piece", side: "home", period: 1, setPiece: "corner", confidence: 0.5 }),
    ev({ kind: "set_piece", side: "home", period: 2, setPiece: "corner", confidence: 0.5 }),
    ev({ kind: "set_piece", side: "home", period: 2, setPiece: "throw_in", confidence: 0.5 }),
    ev({ kind: "pass", side: "unknown", period: 1, outcome: "complete" }),
    ev({ kind: "sprint", side: null, period: null }),
  ];

  it("splits the whole match (0) and each period into ours and theirs, never counting an unknown side", () => {
    const rows = teamFigures(events, "home", [1, 2]);
    const at = (side: "ours" | "theirs", period: number) => {
      const r = rows.find((x) => x.side === side && x.period === period);
      if (!r) throw new Error(`no row ${side} ${period}`);
      return r;
    };
    expect(at("ours", 0)).toMatchObject({
      passesComplete: 2,
      passesIncomplete: 1,
      shots: 1,
      presses: 0,
    });
    expect(at("theirs", 0)).toMatchObject({
      passesComplete: 1,
      passesIncomplete: 0,
      shots: 1,
      presses: 1,
    });
    expect(at("ours", 1).passesComplete).toBe(2);
    expect(at("ours", 2)).toMatchObject({ passesComplete: 0, passesIncomplete: 1, shots: 1 });
    expect(at("theirs", 1).presses).toBe(1);
    expect(rows).toHaveLength(6);
  });

  it("lists set pieces by type with their counts and the events still waiting for a check", () => {
    const rows = teamFigures(events, "home", [1, 2]);
    const whole = rows.find((x) => x.side === "ours" && x.period === 0);
    expect(whole?.setPieces).toEqual([
      { type: "corner", count: 2 },
      { type: "throw_in", count: 1 },
    ]);
    // Three set pieces are guesses; the passes are above the floor.
    expect(whole?.needsReview).toBe(3);
    expect(rows.find((x) => x.side === "theirs" && x.period === 0)?.needsReview).toBe(1);
  });

  it("the other way round when we are away", () => {
    const rows = teamFigures(events, "away", []);
    expect(rows.find((x) => x.side === "ours" && x.period === 0)?.shots).toBe(1);
    expect(rows.find((x) => x.side === "ours" && x.period === 0)?.presses).toBe(1);
    expect(rows).toHaveLength(2);
  });
});

describe("passNetwork", () => {
  const p = (over: Partial<NetworkEvent>): NetworkEvent => ({
    kind: "pass",
    outcome: "complete",
    trackId: "t2",
    receiverTrackId: "t3",
    period: 1,
    ...over,
  });

  it("counts completed passes between two of our tracks per period and for the whole match", () => {
    const edges = passNetwork(
      [
        p({}),
        p({}),
        p({ period: 2 }),
        p({ trackId: "t3", receiverTrackId: "t4" }),
        p({ outcome: "incomplete", receiverTrackId: null }),
        p({ receiverTrackId: null }),
        p({ trackId: null }),
        { kind: "shot", trackId: "t2" },
      ],
      [1, 2],
    );
    expect(edges.filter((e) => e.period === 0)).toEqual([
      { fromTrackId: "t2", toTrackId: "t3", period: 0, count: 3 },
      { fromTrackId: "t3", toTrackId: "t4", period: 0, count: 1 },
    ]);
    expect(edges.filter((e) => e.period === 2)).toEqual([
      { fromTrackId: "t2", toTrackId: "t3", period: 2, count: 1 },
    ]);
    expect(edges.filter((e) => e.period === 1)[0]?.count).toBe(2);
  });

  it("is empty when no pass has a receiver (the opponent's passes never appear)", () => {
    expect(passNetwork([p({ trackId: null, receiverTrackId: null })], [1])).toEqual([]);
  });
});
