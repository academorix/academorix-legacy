/**
 * Snapping math for the board editor, in surface metres. Order of precedence when a
 * token is dragged: a nearby formation slot / anchor wins, then alignment with other
 * elements (with guide lines to draw), then the grid; the result is clamped to bounds.
 */
import type { Point, Rect } from "./surfaces";

export const snapToGrid = (p: Point, grid: number): Point =>
  grid > 0 ? { x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid } : p;

export const clampToRect = (p: Point, r: Rect): Point => ({
  x: Math.min(r.x + r.w, Math.max(r.x, p.x)),
  y: Math.min(r.y + r.h, Math.max(r.y, p.y)),
});

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** The nearest anchor within `threshold`, or null. */
export function nearestAnchor<T extends Point>(
  p: Point,
  anchors: readonly T[],
  threshold: number,
): T | null {
  let best: T | null = null;
  let bestD = threshold;
  for (const a of anchors) {
    const d = distance(p, a);
    if (d <= bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}

export interface Guide {
  axis: "x" | "y";
  /** The aligned coordinate (a vertical guide for axis x). */
  value: number;
}

/** Aligns to the closest x and/or y of other points within `threshold`, with guides. */
export function snapAlign(
  p: Point,
  others: readonly Point[],
  threshold: number,
): { point: Point; guides: Guide[] } {
  let bx: number | null = null;
  let by: number | null = null;
  let dx = threshold;
  let dy = threshold;
  for (const o of others) {
    const ex = Math.abs(o.x - p.x);
    const ey = Math.abs(o.y - p.y);
    if (ex <= dx) {
      dx = ex;
      bx = o.x;
    }
    if (ey <= dy) {
      dy = ey;
      by = o.y;
    }
  }
  const guides: Guide[] = [];
  if (bx !== null) guides.push({ axis: "x", value: bx });
  if (by !== null) guides.push({ axis: "y", value: by });
  return { point: { x: bx ?? p.x, y: by ?? p.y }, guides };
}

/** Constrains a drawn segment's end to `stepDeg` increments around its start (shift-draw). */
export function snapAngle(from: Point, to: Point, stepDeg = 15): Point {
  const len = distance(from, to);
  if (len === 0) return to;
  const step = (stepDeg * Math.PI) / 180;
  const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / step) * step;
  return { x: from.x + len * Math.cos(angle), y: from.y + len * Math.sin(angle) };
}

export interface SnapOptions {
  /** Grid step in metres; 0 = off. */
  grid: number;
  /** Formation slots / named anchors that capture the point. */
  anchors?: readonly Point[];
  anchorThreshold?: number;
  /** Other elements to align with. */
  align?: readonly Point[];
  alignThreshold?: number;
  bounds?: Rect;
}

export interface SnapResult {
  point: Point;
  guides: Guide[];
  /** Index into `anchors` when an anchor captured the point. */
  anchorIndex: number | null;
}

export function snapPoint(p: Point, o: SnapOptions): SnapResult {
  const bound = (q: Point) => (o.bounds ? clampToRect(q, o.bounds) : q);
  if (o.anchors?.length) {
    const hit = nearestAnchor(p, o.anchors, o.anchorThreshold ?? 2);
    if (hit)
      return {
        point: bound({ x: hit.x, y: hit.y }),
        guides: [],
        anchorIndex: o.anchors.indexOf(hit),
      };
  }
  if (o.align?.length) {
    const a = snapAlign(p, o.align, o.alignThreshold ?? 0.8);
    if (a.guides.length) {
      // Snap the free axis to the grid, keep the aligned one exact.
      const g = snapToGrid(a.point, o.grid);
      const point = {
        x: a.guides.some((x) => x.axis === "x") ? a.point.x : g.x,
        y: a.guides.some((x) => x.axis === "y") ? a.point.y : g.y,
      };
      return { point: bound(point), guides: a.guides, anchorIndex: null };
    }
  }
  return { point: bound(snapToGrid(p, o.grid)), guides: [], anchorIndex: null };
}

// --- viewport (pan / zoom) ---------------------------------------------------------------

export interface Viewport {
  /** Pixels per metre. */
  scale: number;
  /** Screen offset of surface origin, px. */
  x: number;
  y: number;
}

/** Fits a surface rect into a screen box with padding. */
export function fitViewport(view: Rect, width: number, height: number, padding = 16): Viewport {
  const scale = Math.max(
    0.01,
    Math.min((width - 2 * padding) / view.w, (height - 2 * padding) / view.h),
  );
  return {
    scale,
    x: (width - view.w * scale) / 2 - view.x * scale,
    y: (height - view.h * scale) / 2 - view.y * scale,
  };
}

export const screenToSurface = (v: Viewport, p: Point): Point => ({
  x: (p.x - v.x) / v.scale,
  y: (p.y - v.y) / v.scale,
});

export const surfaceToScreen = (v: Viewport, p: Point): Point => ({
  x: p.x * v.scale + v.x,
  y: p.y * v.scale + v.y,
});

/** Zooms by `factor` keeping the surface point under `screenPoint` fixed. */
export function zoomAt(
  v: Viewport,
  screenPoint: Point,
  factor: number,
  min = 0.5,
  max = 200,
): Viewport {
  const scale = Math.min(max, Math.max(min, v.scale * factor));
  const at = screenToSurface(v, screenPoint);
  return { scale, x: screenPoint.x - at.x * scale, y: screenPoint.y - at.y * scale };
}

/** Element ids whose point lies inside a (possibly inverted) selection rectangle. */
export function selectInRect(
  items: readonly (Point & { id: string })[],
  a: Point,
  b: Point,
): string[] {
  const r = {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
  return items
    .filter((i) => i.x >= r.x && i.x <= r.x + r.w && i.y >= r.y && i.y <= r.y + r.h)
    .map((i) => i.id);
}
