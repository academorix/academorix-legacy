import { describe, expect, it } from "vitest";

import { VIDEO_FAKE_RESULT_V1 } from "../fixtures/result-v1";
import {
  buildPassMap,
  PASS_LINK_MAX_GAP_MS,
  PASS_MIN_CONFIDENCE,
  PASS_PATTERN_PAIRS_MAX,
  PASS_QUADRANT_MIN_LINKED,
  PASS_QUADRANT_MIN_PLOTTED,
  VIDEO_PASS_QUADRANTS,
  type PassEventInput,
  type PassPlayerInput,
} from "../pass-map";
import { VIDEO_EVENT_KINDS } from "../result-schema";

/*
 * The pass map, pass patterns and the quadrant chart (ACA-1430): made only from pass events. A
 * pass is linked to the next pass of another of our players inside the gap; an opponent's or an
 * unlisted player's pass in between breaks the link; nobody is named unless the caller lists a
 * number and a label for the track.
 */

const PITCH = { lengthM: 100, widthM: 60 };
const pass = (
  tMs: number,
  trackId: string | null,
  xM: number | null,
  yM: number | null,
  confidence = 0.8,
): PassEventInput => ({ tMs, trackId, xM, yM, confidence });
const anon = (...ids: string[]): PassPlayerInput[] =>
  ids.map((trackId) => ({ trackId, number: null, label: "" }));
const build = (
  events: PassEventInput[],
  players: PassPlayerInput[] = anon("t1", "t2", "t3"),
  extra: { fromMs?: number | null; toMs?: number | null } = {},
) => buildPassMap({ pitch: PITCH, events, players, ...extra });

describe("pass kind", () => {
  it("is a kind of the result contract", () => {
    expect(VIDEO_EVENT_KINDS).toContain("pass");
  });
});

describe("buildPassMap: empty and counts", () => {
  it("makes an empty, not-ready map from no events", () => {
    const m = build([]);
    expect(m.totals).toEqual({
      events: 0,
      counted: 0,
      unattributed: 0,
      lowConfidence: 0,
      unplaced: 0,
      linked: 0,
    });
    expect(m.passes).toEqual([]);
    expect(m.players).toEqual([]);
    expect(m.patterns.pairs).toEqual([]);
    expect(m.quadrant).toMatchObject({ ready: false, splitX: null, splitY: null, points: [] });
    expect(m.patterns.grid.cells).toHaveLength(m.patterns.grid.cols * m.patterns.grid.rows);
  });

  it("counts a pass by a track nobody listed, or by no track, as unattributed and maps neither", () => {
    const m = build([
      pass(1000, "t1", 10, 10),
      pass(2000, null, 20, 20),
      pass(3000, "t99", 30, 30),
    ]);
    expect(m.totals).toMatchObject({ events: 3, counted: 1, unattributed: 2 });
    expect(m.passes.map((p) => p.trackId)).toEqual(["t1"]);
    expect(m.players.map((p) => p.trackId)).toEqual(["t1"]);
  });

  it("keeps a pass under the confidence floor out of every number and counts it apart", () => {
    const m = build([
      pass(1000, "t1", 10, 10, PASS_MIN_CONFIDENCE - 0.01),
      pass(2000, "t1", 12, 10, PASS_MIN_CONFIDENCE),
    ]);
    expect(m.totals).toMatchObject({ counted: 1, lowConfidence: 1 });
    expect(m.passes).toHaveLength(1);
    expect(m.players[0]?.passes).toBe(1);
  });

  it("counts a pass with no spot for its player but puts no point on the map", () => {
    const m = build([pass(1000, "t1", null, null), pass(2000, "t1", 10, 10)]);
    expect(m.totals).toMatchObject({ counted: 2, unplaced: 1 });
    expect(m.passes).toHaveLength(1);
    expect(m.players[0]).toMatchObject({ passes: 2, placed: 1 });
  });

  it("takes events in any order and only inside the range", () => {
    const events = [pass(9000, "t1", 10, 10), pass(1000, "t2", 20, 10), pass(5000, "t3", 30, 10)];
    expect(build(events).passes.map((p) => p.tMs)).toEqual([1000, 5000, 9000]);
    const ranged = build(events, anon("t1", "t2", "t3"), { fromMs: 2000, toMs: 8000 });
    expect(ranged.passes.map((p) => p.tMs)).toEqual([5000]);
    expect(ranged.range).toEqual({ fromMs: 2000, toMs: 8000 });
    expect(ranged.totals.events).toBe(1);
  });
});

describe("buildPassMap: links", () => {
  it("links a pass to the next pass of another of our players: receiver, end spot, length", () => {
    const m = build([pass(1000, "t1", 10, 10), pass(3000, "t2", 40, 50)]);
    const [first, second] = m.passes;
    expect(first).toMatchObject({
      trackId: "t1",
      from: { xM: 10, yM: 10 },
      to: { xM: 40, yM: 50 },
      toTrackId: "t2",
      lengthM: 50,
    });
    // The last pass has no follower: a start spot only.
    expect(second).toMatchObject({ trackId: "t2", to: null, toTrackId: null, lengthM: null });
    expect(m.totals.linked).toBe(1);
    expect(m.players.find((p) => p.trackId === "t1")).toMatchObject({ linked: 1, avgLengthM: 50 });
    expect(m.players.find((p) => p.trackId === "t2")).toMatchObject({ received: 1, linked: 0 });
  });

  it("does not link across more than the gap, to the same player, or past an opponent's pass", () => {
    const late = build([pass(0, "t1", 10, 10), pass(PASS_LINK_MAX_GAP_MS + 1, "t2", 40, 10)]);
    expect(late.totals.linked).toBe(0);
    const edge = build([pass(0, "t1", 10, 10), pass(PASS_LINK_MAX_GAP_MS, "t2", 40, 10)]);
    expect(edge.totals.linked).toBe(1);
    const same = build([pass(0, "t1", 10, 10), pass(2000, "t1", 40, 10)]);
    expect(same.totals.linked).toBe(0);
    const between = build([
      pass(0, "t1", 10, 10),
      pass(1000, null, 50, 10),
      pass(2000, "t2", 40, 10),
    ]);
    expect(between.totals.linked).toBe(0);
  });

  it("a low-confidence opponent pass does not break a link; a confident one does", () => {
    const weak = build([
      pass(0, "t1", 10, 10),
      pass(1000, null, 50, 10, 0.2),
      pass(2000, "t2", 40, 10),
    ]);
    expect(weak.totals.linked).toBe(1);
  });

  it("does not link to a pass with no spot", () => {
    const m = build([pass(0, "t1", 10, 10), pass(1000, "t2", null, null)]);
    expect(m.totals.linked).toBe(0);
    expect(m.players.find((p) => p.trackId === "t2")?.passes).toBe(1);
  });
});

describe("buildPassMap: patterns", () => {
  const rally = (): PassEventInput[] => {
    // t1 -> t2 three times, t2 -> t3 once, 100 ms apart inside each hand-over.
    const out: PassEventInput[] = [];
    let t = 0;
    for (let i = 0; i < 3; i += 1) {
      out.push(pass(t, "t1", 10, 10), pass(t + 1000, "t2", 30, 10));
      t += 20_000;
    }
    out.push(pass(t, "t2", 30, 10), pass(t + 1000, "t3", 30, 50));
    return out;
  };

  it("lists a pair from two linked passes, most first, and leaves a single one out", () => {
    const m = build(rally());
    expect(m.patterns.pairs).toEqual([{ fromTrackId: "t1", toTrackId: "t2", count: 3 }]);
    expect(m.totals.linked).toBe(4);
  });

  it("caps the pairs and breaks ties by track order", () => {
    const ids = Array.from({ length: 14 }, (_, i) => `t${i + 1}`);
    const events: PassEventInput[] = [];
    let t = 0;
    for (const [i, id] of ids.entries()) {
      const next = ids[(i + 1) % ids.length];
      for (let r = 0; r < 2; r += 1) {
        events.push(pass(t, id, 10, 10), pass(t + 1000, next ?? id, 20, 10));
        t += 20_000;
      }
    }
    const m = build(events, anon(...ids));
    expect(m.patterns.pairs).toHaveLength(PASS_PATTERN_PAIRS_MAX);
    expect(m.patterns.pairs.every((p) => p.count >= 2)).toBe(true);
    expect(m.patterns.pairs[0]?.fromTrackId).toBe("t1");
  });

  it("splits linked passes into short, medium and long by the pitch length, and along or across", () => {
    const m = build([
      pass(0, "t1", 10, 10),
      pass(1000, "t2", 15, 10), // 5 m: short, lengthwise
      pass(20_000, "t1", 10, 10),
      pass(21_000, "t3", 10, 40), // 30 m: medium (0.30 is >= the long edge, see below), across
      pass(40_000, "t1", 10, 10),
      pass(41_000, "t2", 10, 30), // 20 m: medium, across
    ]);
    expect(m.patterns.bands).toEqual({ short: 1, medium: 1, long: 1 });
    expect(m.patterns.lanes).toEqual({ lengthwise: 1, across: 2 });
  });

  it("counts pass origins on the grid and by pitch half", () => {
    const m = build([
      pass(0, "t1", 5, 5), // col 0, row 0, low-x low-y
      pass(30_000, "t1", 95, 55), // col 2, row 2, high-x high-y
      pass(60_000, "t1", 60, 5), // col 1, row 0, high-x low-y
    ]);
    const { cols, cells } = m.patterns.grid;
    expect(cells[0]).toBe(1);
    expect(cells[2 * cols + 2]).toBe(1);
    expect(cells[1]).toBe(1);
    expect(cells.reduce((a, b) => a + b, 0)).toBe(3);
    expect(m.patterns.halves).toEqual([
      { xHalf: 0, yHalf: 0, passes: 1 },
      { xHalf: 1, yHalf: 0, passes: 1 },
      { xHalf: 0, yHalf: 1, passes: 0 },
      { xHalf: 1, yHalf: 1, passes: 1 },
    ]);
  });

  it("clamps a spot outside the pitch into the edge cell", () => {
    const m = build([pass(0, "t1", -5, 200), pass(30_000, "t1", 150, -3)]);
    const { cols, cells } = m.patterns.grid;
    expect(cells[2 * cols + 0]).toBe(1);
    expect(cells[2]).toBe(1);
  });
});

describe("buildPassMap: quadrant chart", () => {
  /** Player `id` plays `n` passes, each linked to a fresh receiver `length` metres away. */
  const volume = (id: string, n: number, length: number, start: number): PassEventInput[] => {
    const out: PassEventInput[] = [];
    for (let i = 0; i < n; i += 1) {
      const t = start + i * 20_000;
      out.push(pass(t, id, 10, 10), pass(t + 1000, "rx", 10 + length, 10));
    }
    return out;
  };

  it("is not ready below four plotted players: no splits, no quadrants", () => {
    const m = build(volume("t1", PASS_QUADRANT_MIN_LINKED, 10, 0), anon("t1", "rx"));
    expect(m.quadrant.ready).toBe(false);
    expect(m.quadrant.splitX).toBeNull();
    expect(m.quadrant.points.map((p) => p.quadrant)).toEqual([null]);
  });

  it("does not plot a player with too few linked passes", () => {
    const m = build(volume("t1", PASS_QUADRANT_MIN_LINKED - 1, 10, 0), anon("t1", "rx"));
    expect(m.quadrant.points).toEqual([]);
    expect(m.quadrant.notPlotted).toBe(2);
  });

  it("sets the four quadrants from the middle player's passes and length", () => {
    const events = [
      ...volume("t1", 12, 30, 0), // busy, long
      ...volume("t2", 12, 8, 1_000_000), // busy, short
      ...volume("t3", 6, 32, 2_000_000), // quiet, long
      ...volume("t4", 6, 6, 3_000_000), // quiet, short
    ];
    const m = build(events, anon("t1", "t2", "t3", "t4", "rx"));
    expect(m.quadrant.ready).toBe(true);
    expect(m.quadrant.points).toHaveLength(PASS_QUADRANT_MIN_PLOTTED);
    const of = (id: string) => m.quadrant.points.find((p) => p.trackId === id)?.quadrant;
    expect(of("t1")).toBe("busy_long");
    expect(of("t2")).toBe("busy_short");
    expect(of("t3")).toBe("quiet_long");
    expect(of("t4")).toBe("quiet_short");
    expect(new Set(m.quadrant.points.map((p) => p.quadrant))).toEqual(
      new Set(VIDEO_PASS_QUADRANTS),
    );
    expect(m.quadrant.splitX).toBe(9);
    expect(m.quadrant.splitY).toBe(19);
  });
});

describe("buildPassMap: who is named", () => {
  it("carries a number and a label only where the caller listed them", () => {
    const players: PassPlayerInput[] = [
      { trackId: "t1", number: 7, label: "Adam H." },
      { trackId: "t2", number: null, label: "" },
    ];
    const m = build([pass(0, "t1", 10, 10), pass(1000, "t2", 20, 10)], players);
    expect(m.players.find((p) => p.trackId === "t1")).toMatchObject({
      number: 7,
      label: "Adam H.",
    });
    expect(m.players.find((p) => p.trackId === "t2")).toMatchObject({ number: null, label: "" });
    expect(JSON.stringify(m)).not.toMatch(/athlete/i);
  });

  it("orders players by passes, then track order (t2 before t10)", () => {
    const m = build(
      [
        pass(0, "t10", 10, 10),
        pass(30_000, "t2", 10, 10),
        pass(60_000, "t3", 10, 10),
        pass(90_000, "t3", 10, 10),
      ],
      anon("t2", "t3", "t10"),
    );
    expect(m.players.map((p) => p.trackId)).toEqual(["t3", "t2", "t10"]);
  });
});

describe("buildPassMap: the fake result", () => {
  const homeTracks = VIDEO_FAKE_RESULT_V1.tracks.filter((t) => t.teamSide === "home");
  const home = new Set(homeTracks.map((t) => t.trackId));
  const events: PassEventInput[] = VIDEO_FAKE_RESULT_V1.events
    .filter((e) => e.kind === "pass")
    // As ingest stores them: an opponent's pass keeps no track.
    .map((e) =>
      pass(
        e.tMs,
        e.trackId !== null && home.has(e.trackId) ? e.trackId : null,
        e.xM,
        e.yM,
        e.confidence,
      ),
    );

  it("accounts for every pass event exactly once", () => {
    const m = buildPassMap({ pitch: VIDEO_FAKE_RESULT_V1.pitch, events, players: anon(...home) });
    expect(m.totals.events).toBe(events.length);
    expect(m.totals.counted + m.totals.unattributed + m.totals.lowConfidence).toBe(events.length);
    expect(m.passes).toHaveLength(m.totals.counted - m.totals.unplaced);
    expect(m.totals.counted).toBeGreaterThan(0);
    expect(m.totals.linked).toBeLessThanOrEqual(m.totals.counted);
    // Only our side's tracks are ever listed.
    for (const p of m.players) expect(home.has(p.trackId)).toBe(true);
    expect(m.patterns.bands.short + m.patterns.bands.medium + m.patterns.bands.long).toBe(
      m.totals.linked,
    );
    expect(m.patterns.lanes.lengthwise + m.patterns.lanes.across).toBe(m.totals.linked);
  });

  it("is deterministic", () => {
    const a = buildPassMap({ pitch: VIDEO_FAKE_RESULT_V1.pitch, events, players: anon(...home) });
    const b = buildPassMap({
      pitch: VIDEO_FAKE_RESULT_V1.pitch,
      events: [...events].reverse(),
      players: anon(...home),
    });
    expect(b).toEqual(a);
  });
});
