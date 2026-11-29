import { describe, expect, it } from "vitest";

import type { Id } from "../../core/ids";
import { sport } from "../../sports/sports";
import { surface } from "../surfaces";
import {
  BASKETBALL_EVENT_MAP,
  FOOTBALL_EVENT_MAP,
  TENNIS_EVENT_MAP,
  checkMapEvent,
  eventMapTransform,
  filterEvents,
  heatGrid,
  sessionTrend,
  toEventPoint,
  zoneOf,
  zoneStats,
  type MapEvent,
} from "../event-map";

let n = 0;
const ev = (over: Partial<MapEvent> = {}): MapEvent => ({
  id: `e${n++}`,
  athleteId: "ath_a" as Id<"athlete">,
  sessionId: "evt_1" as Id<"event">,
  kind: "shot",
  from: { x: 0.5, y: 0.05 },
  target: null,
  result: "success",
  t: 0,
  period: 1,
  ...over,
});

describe("event map config", () => {
  it("comes from sport(key), absent for sports without a map", () => {
    expect(sport("basketball").studio.eventMap).toBe(BASKETBALL_EVENT_MAP);
    expect(sport("swimming").studio.eventMap).toBeUndefined();
  });
});

describe("zoneOf", () => {
  it("classifies basketball zones in order", () => {
    expect(zoneOf(BASKETBALL_EVENT_MAP, { x: 0.5, y: 0.1 })).toBe("paint");
    expect(zoneOf(BASKETBALL_EVENT_MAP, { x: 0.02, y: 0.1 })).toBe("corner_three");
    expect(zoneOf(BASKETBALL_EVENT_MAP, { x: 0.5, y: 0.7 })).toBe("above_break_three");
    expect(zoneOf(BASKETBALL_EVENT_MAP, { x: 0.25, y: 0.3 })).toBe("mid_range");
  });

  it("classifies football zones", () => {
    expect(zoneOf(FOOTBALL_EVENT_MAP, { x: 0.5, y: 0.05 })).toBe("six_yard");
    expect(zoneOf(FOOTBALL_EVENT_MAP, { x: 0.5, y: 0.2 })).toBe("box");
    expect(zoneOf(FOOTBALL_EVENT_MAP, { x: 0.5, y: 0.6 })).toBe("outside");
  });
});

describe("checkMapEvent", () => {
  it("accepts a valid event and rejects bad ones", () => {
    expect(checkMapEvent(FOOTBALL_EVENT_MAP, ev({ target: "on_target" }))).toBeNull();
    expect(checkMapEvent(FOOTBALL_EVENT_MAP, ev({ kind: "dunk" }))).toBe("Unknown event kind.");
    expect(checkMapEvent(FOOTBALL_EVENT_MAP, ev({ from: { x: 1.2, y: 0 } }))).toMatch(
      /off the map/,
    );
    expect(checkMapEvent(FOOTBALL_EVENT_MAP, ev({ target: "rim" }))).toBe("Unknown target.");
    expect(checkMapEvent(FOOTBALL_EVENT_MAP, ev({ t: -1 }))).not.toBeNull();
    expect(checkMapEvent(FOOTBALL_EVENT_MAP, ev({ period: 0 }))).not.toBeNull();
  });
});

describe("aggregations", () => {
  const events = [
    ev({ from: { x: 0.5, y: 0.1 } }),
    ev({ from: { x: 0.5, y: 0.1 }, result: "fail" }),
    ev({ from: { x: 0.5, y: 0.7 }, result: "fail", sessionId: "evt_2" as Id<"event">, period: 2 }),
    ev({
      from: { x: 0.5, y: 0.7 },
      athleteId: "ath_b" as Id<"athlete">,
      sessionId: "evt_2" as Id<"event">,
    }),
  ];

  it("computes % by zone in zone order", () => {
    const stats = zoneStats(BASKETBALL_EVENT_MAP, events);
    expect(stats.map((s) => s.zone)).toEqual([
      "paint",
      "corner_three",
      "above_break_three",
      "mid_range",
    ]);
    expect(stats[0]).toMatchObject({ attempts: 2, successes: 1, pct: 50 });
    expect(stats[1]).toMatchObject({ attempts: 0, pct: null });
  });

  it("filters by athlete, zone and period", () => {
    expect(filterEvents(BASKETBALL_EVENT_MAP, events, { athleteIds: ["ath_b"] })).toHaveLength(1);
    expect(filterEvents(BASKETBALL_EVENT_MAP, events, { zones: ["paint"] })).toHaveLength(2);
    expect(filterEvents(BASKETBALL_EVENT_MAP, events, { periods: [2] })).toHaveLength(1);
  });

  it("trends per session", () => {
    expect(sessionTrend(events)).toEqual([
      { sessionId: "evt_1", attempts: 2, successes: 1, pct: 50 },
      { sessionId: "evt_2", attempts: 2, successes: 1, pct: 50 },
    ]);
  });

  it("bins a heat grid, clamping the far edge", () => {
    const grid = heatGrid([...events, ev({ from: { x: 1, y: 1 } })], 2, 2);
    expect(grid).toEqual([0, 2, 0, 3]);
  });
});

describe("eventMapTransform", () => {
  const apply = (m: readonly number[], sx: number, sy: number) => ({
    x: m[0]! * sx + m[2]! * sy + m[4]!,
    y: m[1]! * sx + m[3]! * sy + m[5]!,
  });

  it("puts the football goal at the top centre of the map", () => {
    expect(apply(eventMapTransform(FOOTBALL_EVENT_MAP), 105, 34)).toEqual({ x: 34, y: 0 });
    // Half-way line at the near touchline → bottom corner of the map.
    expect(apply(eventMapTransform(FOOTBALL_EVENT_MAP), 52.5, 0)).toEqual({ x: 0, y: 52.5 });
  });

  it("puts the basketball rim 1.575 m below the top centre", () => {
    expect(apply(eventMapTransform(BASKETBALL_EVENT_MAP), 1.575, 7.5)).toEqual({
      x: 7.5,
      y: 1.575,
    });
  });

  it("converts a tap back to a normalised point the zones understand", () => {
    expect(zoneOf(BASKETBALL_EVENT_MAP, toEventPoint(BASKETBALL_EVENT_MAP, 7.5, 1.575))).toBe(
      "paint",
    );
    expect(toEventPoint(FOOTBALL_EVENT_MAP, -3, 80)).toEqual({ x: 0, y: 1 });
  });

  // ACA-315: the tennis map is one half court, baseline at the top (target "start"), net at y = 1.
  describe("tennis", () => {
    const m = eventMapTransform(TENNIS_EVENT_MAP);
    const f = surface("tennis").field;
    const point = (sx: number, sy: number) => {
      const p = apply(m, sx, sy);
      return toEventPoint(TENNIS_EVENT_MAP, p.x, p.y);
    };
    const near = (x: number, y: number) => ({ x: expect.closeTo(x, 9), y: expect.closeTo(y, 9) });

    it("maps the baseline corners to the top and the net corners to y = 1", () => {
      expect(point(f.x, f.y)).toEqual(near(1, 0));
      expect(point(f.x, f.y + f.h)).toEqual(near(0, 0));
      expect(point(f.x + f.w / 2, f.y)).toEqual(near(1, 1));
      expect(point(f.x + f.w / 2, f.y + f.h)).toEqual(near(0, 1));
    });

    it("puts the whole net line at y = 1 and the centre mark on x = 0.5", () => {
      for (const sy of [0, 2.5, 5.485, 8, 10.97]) expect(point(11.885, sy).y).toBeCloseTo(1, 9);
      expect(point(0, 5.485)).toEqual(near(0.5, 0));
    });

    it("round-trips a point through the map and back to the court", () => {
      // The matrix [a b c d e f] maps (sx, sy) → (a·sx + c·sy + e, b·sx + d·sy + f); invert it.
      const [a, b, c, d, e, g] = m;
      const det = a * d - b * c;
      const back = (mx: number, my: number) => ({
        x: (d * (mx - e) - c * (my - g)) / det,
        y: (a * (my - g) - b * (mx - e)) / det,
      });
      for (const [sx, sy] of [
        [3, 2],
        [6.4, 5.485],
        [11.885, 9.6],
        [0.5, 10],
      ] as const) {
        const p = point(sx, sy);
        const r = back(p.x * TENNIS_EVENT_MAP.area.w, p.y * TENNIS_EVENT_MAP.area.d);
        expect(r.x).toBeCloseTo(sx, 9);
        expect(r.y).toBeCloseTo(sy, 9);
      }
    });

    it("lines the service boxes up with the service line and the centre line", () => {
      // Just inside the service line (6.40 m from the net), either side of the centre service line.
      expect(zoneOf(TENNIS_EVENT_MAP, point(5.6, 3))).toBe("deuce_box");
      expect(zoneOf(TENNIS_EVENT_MAP, point(5.6, 8))).toBe("ad_box");
      expect(zoneOf(TENNIS_EVENT_MAP, point(3, 5))).toBe("deep");
    });
  });
});
