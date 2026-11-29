import type { Rect, Space, Vec2 } from "./model";

/* Plan geometry in metres: rotated rectangles, overlap by separating axes, point in polygon. */

export const deg = (d: number) => (d * Math.PI) / 180;

export const rectCentre = (r: Rect): Vec2 => [r[0] + r[2] / 2, r[1] + r[3] / 2];

/** The four corners of a space on the plan, clockwise from its top-left, after its rotation. */
export function corners(rect: Rect, rotationDeg = 0): Vec2[] {
  const [cx, cy] = rectCentre(rect);
  const hw = rect[2] / 2;
  const hd = rect[3] / 2;
  const a = deg(rotationDeg);
  const c = Math.cos(a);
  const s = Math.sin(a);
  return (
    [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ] as Vec2[]
  ).map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
}

export const spaceCorners = (s: Pick<Space, "rect" | "rotation">) => corners(s.rect, s.rotation);

/** Axis-aligned box around corners: [x0, y0, x1, y1]. */
export function bounds(pts: Vec2[]): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

/** Two convex polygons overlap by more than `slack` metres (touching is not an overlap). */
export function polygonsOverlap(a: Vec2[], b: Vec2[], slack = 0.01): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!;
      const q = poly[(i + 1) % poly.length]!;
      const nx = q[1] - p[1];
      const ny = p[0] - q[0];
      const len = Math.hypot(nx, ny) || 1;
      const project = (pts: Vec2[]) => {
        let lo = Infinity;
        let hi = -Infinity;
        for (const [x, y] of pts) {
          const v = (x * nx + y * ny) / len;
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
        return [lo, hi] as const;
      };
      const [a0, a1] = project(a);
      const [b0, b1] = project(b);
      if (a1 - slack <= b0 || b1 - slack <= a0) return false;
    }
  }
  return true;
}

export function pointInPolygon([x, y]: Vec2, poly: Vec2[], eps = 0.02): boolean {
  // On an edge counts as inside.
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / l2));
    if (Math.hypot(x - (p[0] + t * dx), y - (p[1] + t * dy)) <= eps) return true;
  }
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export const rectInside = (inner: Rect, outer: Rect, eps = 0.02) =>
  inner[0] >= outer[0] - eps &&
  inner[1] >= outer[1] - eps &&
  inner[0] + inner[2] <= outer[0] + outer[2] + eps &&
  inner[1] + inner[3] <= outer[1] + outer[3] + eps;

export function polygonArea(poly: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

/** outer minus holes (all [x, y, w, d], axis-aligned): rectangles that tile the difference. */
export function rectsMinus(outer: Rect, holes: Rect[]): Rect[] {
  const xs = new Set([outer[0], outer[0] + outer[2]]);
  const ys = new Set([outer[1], outer[1] + outer[3]]);
  for (const h of holes) {
    for (const v of [h[0], h[0] + h[2]]) if (v > outer[0] && v < outer[0] + outer[2]) xs.add(v);
    for (const v of [h[1], h[1] + h[3]]) if (v > outer[1] && v < outer[1] + outer[3]) ys.add(v);
  }
  const X = [...xs].sort((a, b) => a - b);
  const Y = [...ys].sort((a, b) => a - b);
  const out: Rect[] = [];
  for (let i = 0; i < X.length - 1; i++)
    for (let j = 0; j < Y.length - 1; j++) {
      const cx = (X[i]! + X[i + 1]!) / 2;
      const cy = (Y[j]! + Y[j + 1]!) / 2;
      if (holes.some((h) => cx > h[0] && cx < h[0] + h[2] && cy > h[1] && cy < h[1] + h[3]))
        continue;
      out.push([X[i]!, Y[j]!, X[i + 1]! - X[i]!, Y[j + 1]! - Y[j]!]);
    }
  return out;
}

/** A small seeded generator (xorshift32): the same seed gives the same sequence, everywhere. */
export function rng(seed: number): () => number {
  let s = seed | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export const round = (v: number, places = 2) => {
  const f = 10 ** places;
  return Math.round(v * f) / f;
};
