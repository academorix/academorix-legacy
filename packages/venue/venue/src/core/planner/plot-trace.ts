/*
 * Planner by Academorix, the plot step (ACA-3919): a plot traced on the satellite view becomes the plan's plot. The person
 * clicks the corners of the plot on the map; this file turns those corners (WGS84 degrees) into what the engine fits options
 * on: the long side `w`, the short side `d` (metres), the bearing of the long side (degrees clockwise from north) and the
 * traced area (square metres).
 *
 * Pure: no I/O, no clock, no map library. The corners are projected onto a flat plane around their centre (a plot is at most
 * a couple of kilometres across, so the error is far below a metre), checked (enough corners, no crossing sides, a real
 * area), and the smallest rectangle around the outline gives the sizes. That rectangle is what the options must fit inside;
 * the traced outline and its area are kept beside it so a screen can draw the real shape.
 *
 * A traced plot is a place, never a person: no name, no address text, only corners and sizes (PLANNER-BRIEF rule 7).
 */

/** Where the plot's size came from: traced on the satellite view, measured on an uploaded site plan, or typed. */
export type PlotSource = "satellite" | "site_plan" | "typed";

export const PLOT_SOURCES: readonly PlotSource[] = ["satellite", "site_plan", "typed"];

/** A corner of a traced plot, in WGS84 degrees. */
export interface LatLng {
  lat: number;
  lng: number;
}

/** The fewest and the most corners a traced plot may have. */
export const TRACE_MIN_POINTS = 3;
export const TRACE_MAX_POINTS = 64;
/** The smallest traced area the Planner keeps, square metres (anything smaller is a slip of the mouse). */
export const TRACE_MIN_AREA_SQM = 25;

/** Mean Earth radius in metres (IUGG). */
const EARTH_RADIUS_M = 6_371_008.8;
const RAD = Math.PI / 180;

/** A point on the flat plane around the trace's centre: x metres east, y metres north. */
export type PlanePoint = [x: number, y: number];

/** What a trace becomes: the rectangle the options fit in, and the traced shape itself. */
export interface TracedPlot {
  /** The long side of the smallest rectangle around the outline, metres (two decimals). */
  w: number;
  /** The short side, metres (two decimals). */
  d: number;
  /** Bearing of the long side, degrees clockwise from north, 0 up to (not including) 180, one decimal. */
  bearingDeg: number;
  /** The traced outline's area, square metres (whole). */
  areaSqm: number;
  /** The outline on the flat plane, metres east and north of its centre (for drawing). */
  outline: PlanePoint[];
}

/** Why a trace can't be used, as a stable word a screen maps to its own sentence. */
export type TraceProblem =
  | "too_few_points"
  | "too_many_points"
  | "not_a_coordinate"
  | "repeated_point"
  | "sides_cross"
  | "too_small";

const isCoordinate = (p: unknown): p is LatLng =>
  typeof p === "object" &&
  p !== null &&
  typeof (p as LatLng).lat === "number" &&
  typeof (p as LatLng).lng === "number" &&
  Number.isFinite((p as LatLng).lat) &&
  Number.isFinite((p as LatLng).lng) &&
  Math.abs((p as LatLng).lat) <= 90 &&
  Math.abs((p as LatLng).lng) <= 180;

/**
 * The corners projected onto a flat plane around their centre (equirectangular about the mean latitude). The trace is
 * closed implicitly: the last corner joins the first. A trace that crosses the 180th meridian is unwrapped first.
 */
export function projectTrace(points: readonly LatLng[]): PlanePoint[] {
  if (!points.length) return [];
  const lng0 = points[0]!.lng;
  // Unwrap across the antimeridian so a plot on it is not 40,000 km wide.
  const lngs = points.map((p) => {
    let l = p.lng;
    while (l - lng0 > 180) l -= 360;
    while (l - lng0 < -180) l += 360;
    return l;
  });
  const latC = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const lngC = lngs.reduce((s, l) => s + l, 0) / lngs.length;
  const kx = EARTH_RADIUS_M * RAD * Math.cos(latC * RAD);
  const ky = EARTH_RADIUS_M * RAD;
  return points.map((p, i) => [(lngs[i]! - lngC) * kx, (p.lat - latC) * ky]);
}

/** The area enclosed by a closed outline on the plane (shoelace), square metres, always positive. */
export function traceOutlineArea(pts: readonly PlanePoint[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[(i + 1) % pts.length]!;
    s += x0 * y1 - x1 * y0;
  }
  return Math.abs(s) / 2;
}

const cross = (o: PlanePoint, a: PlanePoint, b: PlanePoint) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Whether two segments p1-p2 and q1-q2 properly cross (touching at a shared end does not count). */
function segmentsCross(p1: PlanePoint, p2: PlanePoint, q1: PlanePoint, q2: PlanePoint): boolean {
  const d1 = cross(q1, q2, p1);
  const d2 = cross(q1, q2, p2);
  const d3 = cross(p1, p2, q1);
  const d4 = cross(p1, p2, q2);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Whether any two sides of the closed outline cross (a bow tie): such an outline has no single inside. */
export function sidesCross(pts: readonly PlanePoint[]): boolean {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a1 = pts[i]!;
    const a2 = pts[(i + 1) % n]!;
    for (let j = i + 1; j < n; j++) {
      // Neighbouring sides share a corner; they can't cross.
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
      if (segmentsCross(a1, a2, pts[j]!, pts[(j + 1) % n]!)) return true;
    }
  }
  return false;
}

/** The convex hull (Andrew's monotone chain), counter-clockwise, without repeating the first corner. */
export function convexHull(pts: readonly PlanePoint[]): PlanePoint[] {
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const lower: PlanePoint[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0)
      lower.pop();
    lower.push(p);
  }
  const upper: PlanePoint[] = [];
  for (const p of [...sorted].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0)
      upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * The smallest-area rectangle around the outline (rotating the hull's sides: the best rectangle has one side on a hull
 * side). Returns its long and short sides and the long side's bearing, clockwise from north, in [0, 180).
 */
export function minimumRectangle(pts: readonly PlanePoint[]): {
  w: number;
  d: number;
  bearingDeg: number;
} {
  const hull = convexHull(pts);
  let best = { area: Number.POSITIVE_INFINITY, w: 0, d: 0, bearingDeg: 0 };
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len === 0) continue;
    // The side's direction (u) and its normal (v), as unit vectors.
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const [x, y] of hull) {
      const u = x * ux + y * uy;
      const v = -x * uy + y * ux;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const along = maxU - minU;
    const across = maxV - minV;
    const area = along * across;
    if (area < best.area - 1e-9) {
      // The long side's direction: u when the rectangle is longer along the side, else the normal.
      const [lx, ly] = along >= across ? [ux, uy] : [-uy, ux];
      // Bearing clockwise from north of a direction (x east, y north); a side has no head, so fold into [0, 180).
      let bearing = Math.atan2(lx, ly) / RAD;
      bearing = ((bearing % 180) + 180) % 180;
      best = {
        area,
        w: Math.max(along, across),
        d: Math.min(along, across),
        bearingDeg: bearing,
      };
    }
  }
  return { w: best.w, d: best.d, bearingDeg: best.bearingDeg };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** The first problem with a trace, or null when it can be used. */
export function traceProblem(points: readonly unknown[]): TraceProblem | null {
  if (points.length < TRACE_MIN_POINTS) return "too_few_points";
  if (points.length > TRACE_MAX_POINTS) return "too_many_points";
  if (!points.every(isCoordinate)) return "not_a_coordinate";
  const plane = projectTrace(points as LatLng[]);
  // Two corners closer than 10 cm are one corner clicked twice.
  for (let i = 0; i < plane.length; i++)
    for (let j = i + 1; j < plane.length; j++)
      if (Math.hypot(plane[i]![0] - plane[j]![0], plane[i]![1] - plane[j]![1]) < 0.1)
        return "repeated_point";
  if (sidesCross(plane)) return "sides_cross";
  if (traceOutlineArea(plane) < TRACE_MIN_AREA_SQM) return "too_small";
  return null;
}

/**
 * The plot a trace describes, or the trace's first problem. The rectangle's sides become the plan's `w` and `d`; the
 * bearing is the long side's. Sizes keep two decimals (centimetres), the bearing one, the area none.
 */
export function plotFromTrace(
  points: readonly LatLng[],
): { ok: true; plot: TracedPlot } | { ok: false; problem: TraceProblem } {
  const problem = traceProblem(points);
  if (problem) return { ok: false, problem };
  const outline = projectTrace(points);
  const rect = minimumRectangle(outline);
  return {
    ok: true,
    plot: {
      w: round2(rect.w),
      d: round2(rect.d),
      bearingDeg: round1(rect.bearingDeg) % 180,
      areaSqm: Math.round(traceOutlineArea(outline)),
      outline: outline.map(([x, y]) => [round2(x), round2(y)] as PlanePoint),
    },
  };
}
