import { describe, expect, it } from "vitest";

import {
  TRACE_MAX_POINTS,
  convexHull,
  minimumRectangle,
  plotFromTrace,
  traceOutlineArea,
  projectTrace,
  sidesCross,
  traceProblem,
  type LatLng,
  type PlanePoint,
} from "../plot-trace";

/*
 * The plot step's satellite trace (ACA-3919): corners clicked on the map become the plot the options fit in. The brief's
 * sample plot (Al Ain North) is 100 x 60 m with its long side running east to west; traced on the map it must come back as
 * that plot, whichever corner the person starts from and whichever way round they go.
 */

/** Metres per degree of latitude, and of longitude at `lat` (the same sphere as the projection). */
const M_PER_DEG = (6_371_008.8 * Math.PI) / 180;
const mPerDegLng = (lat: number) => M_PER_DEG * Math.cos((lat * Math.PI) / 180);

/** A rectangle of `w` x `d` metres centred on (lat, lng), its `w` side turned `bearing` degrees clockwise from north. */
function rect(lat: number, lng: number, w: number, d: number, bearing: number): LatLng[] {
  const b = (bearing * Math.PI) / 180;
  // Unit vectors (east, north) along the long side and across it.
  const along: PlanePoint = [Math.sin(b), Math.cos(b)];
  const across: PlanePoint = [Math.cos(b), -Math.sin(b)];
  return [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ].map(([u, v]) => {
    const x = u! * along[0] + v! * across[0];
    const y = u! * along[1] + v! * across[1];
    return { lat: lat + y / M_PER_DEG, lng: lng + x / mPerDegLng(lat) };
  });
}

const AL_AIN = { lat: 24.2075, lng: 55.7447 };

describe("a traced plot becomes the plan's plot", () => {
  it("gives back the brief's 100 x 60 m plot, long side east to west", () => {
    const r = plotFromTrace(rect(AL_AIN.lat, AL_AIN.lng, 100, 60, 90));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plot.w).toBeCloseTo(100, 0);
    expect(r.plot.d).toBeCloseTo(60, 0);
    expect(r.plot.bearingDeg).toBeCloseTo(90, 0);
    expect(r.plot.areaSqm).toBeGreaterThan(5990);
    expect(r.plot.areaSqm).toBeLessThan(6010);
    expect(r.plot.outline).toHaveLength(4);
  });

  it("finds a turned plot's bearing, folded into 0 up to 180", () => {
    for (const bearing of [0, 30, 135, 170]) {
      const r = plotFromTrace(rect(AL_AIN.lat, AL_AIN.lng, 120, 40, bearing));
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.plot.w).toBeCloseTo(120, 0);
      expect(r.plot.d).toBeCloseTo(40, 0);
      expect(r.plot.bearingDeg).toBeGreaterThanOrEqual(0);
      expect(r.plot.bearingDeg).toBeLessThan(180);
      expect(
        Math.min(
          Math.abs(r.plot.bearingDeg - bearing),
          180 - Math.abs(r.plot.bearingDeg - bearing),
        ),
      ).toBeLessThan(0.5);
    }
  });

  it("does not depend on the starting corner or the direction", () => {
    const corners = rect(AL_AIN.lat, AL_AIN.lng, 100, 60, 90);
    const a = plotFromTrace(corners);
    const b = plotFromTrace([...corners.slice(2), ...corners.slice(0, 2)].reverse());
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(b.plot.w).toBeCloseTo(a.plot.w, 1);
    expect(b.plot.d).toBeCloseTo(a.plot.d, 1);
    expect(b.plot.areaSqm).toBe(a.plot.areaSqm);
  });

  it("fits an L-shaped plot in its smallest rectangle and keeps the real area", () => {
    // 100 x 60 with a 40 x 30 corner cut out: area 6000 - 1200.
    const L: PlanePoint[] = [
      [0, 0],
      [100, 0],
      [100, 30],
      [60, 30],
      [60, 60],
      [0, 60],
    ];
    expect(traceOutlineArea(L)).toBe(4800);
    const r = minimumRectangle(L);
    expect(r.w).toBeCloseTo(100, 6);
    expect(r.d).toBeCloseTo(60, 6);
    expect(convexHull(L)).toHaveLength(5);
  });

  it("works on a plot across the 180th meridian", () => {
    const r = plotFromTrace(rect(-16.5, 179.9995, 100, 60, 90));
    expect(r.ok).toBe(true);
    expect(r.ok ? r.plot.w : Number.NaN).toBeCloseTo(100, 0);
  });
});

describe("a trace the Planner can't use is refused with its reason", () => {
  const ok = rect(AL_AIN.lat, AL_AIN.lng, 100, 60, 90);

  it("needs at least three corners and at most the limit", () => {
    expect(traceProblem(ok.slice(0, 2))).toBe("too_few_points");
    expect(traceProblem(Array.from({ length: TRACE_MAX_POINTS + 1 }, () => ok[0]))).toBe(
      "too_many_points",
    );
  });

  it("refuses what is not a coordinate", () => {
    for (const bad of [
      { lat: 91, lng: 0 },
      { lat: 0, lng: 181 },
      { lat: Number.NaN, lng: 0 },
      { lat: "24", lng: 55 },
      null,
    ])
      expect(traceProblem([...ok.slice(0, 3), bad])).toBe("not_a_coordinate");
  });

  it("refuses a corner clicked twice", () => {
    expect(traceProblem([ok[0], ok[1], ok[1], ok[2]])).toBe("repeated_point");
  });

  it("refuses an outline whose sides cross (a bow tie)", () => {
    const bowTie = [ok[0]!, ok[2]!, ok[1]!, ok[3]!];
    expect(sidesCross(projectTrace(bowTie))).toBe(true);
    expect(traceProblem(bowTie)).toBe("sides_cross");
    expect(plotFromTrace(bowTie)).toEqual({ ok: false, problem: "sides_cross" });
  });

  it("refuses a sliver smaller than a real plot", () => {
    expect(traceProblem(rect(AL_AIN.lat, AL_AIN.lng, 4, 4, 0))).toBe("too_small");
  });
});
