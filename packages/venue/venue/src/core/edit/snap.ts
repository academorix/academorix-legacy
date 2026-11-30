import { bounds, corners, deg, rectCentre, round, spaceCorners } from "../model/geometry";
import { levelsOf, type Rect, type Vec2, type VenueModel } from "../model/model";
import { MIN_SIDE, normaliseRotation } from "./ops";

/*
 * Snapping and handles for the plan editor (E1). Pure: the editor passes a model and a proposed position, and
 * gets back the snapped one plus the guides to draw while dragging. Snaps to the edges and centres of the
 * neighbours, of the buildings and of the plot outline when one is within 0.6 m; when none is, the LEFT and TOP
 * edges of the box go to the 0.5 m grid (the neighbour wins over the grid; the centre and right edge never go to
 * the grid, so a space whose width is not a multiple of 0.5 m still starts on a grid line). Everything is metres
 * in the plan frame.
 */

export const GRID = 0.5;
export const SNAP_RANGE = 0.6;

/** A line to draw while snapping: `axis` "x" is a vertical line at x = `at`, spanning y from `from` to `to`. */
export interface Guide {
  axis: "x" | "y";
  at: number;
  from: number;
  to: number;
  /** What it lined up with. */
  with: "space" | "building" | "plot" | "grid";
}

export interface SnapOptions {
  /** Space ids that do not attract (the ones being moved, with their parts). */
  ignore?: Iterable<string>;
  /** The floor being edited: spaces of other floors do not attract. Null = the ground / outdoors. */
  level?: number | null;
  /**
   * The thing being placed or moved is outdoors (no building): it snaps to the outdoor neighbours and the ground
   * floor whatever floor the editor shows. Also assumed when every id in `ignore` is an outdoor space.
   */
  outdoor?: boolean;
  /** Grid step in metres; 0 switches the grid off. */
  grid?: number;
  /** Reach of the edge snaps in metres. */
  range?: number;
  /** Switch off the edge and centre snaps too (the person holds a key). */
  off?: boolean;
}

interface Target {
  v: number;
  lo: number;
  hi: number;
  with: Guide["with"];
}

function targets(m: VenueModel, o: SnapOptions): { x: Target[]; y: Target[] } {
  const ignore = new Set(o.ignore ?? []);
  const moving = [...ignore].map((id) => m.spaces.find((s) => s.id === id)).filter(Boolean);
  const outdoor = o.outdoor ?? (moving.length > 0 && moving.every((s) => s!.buildingId === null));
  // an outdoor space lives on the ground: it never follows the floor the editor happens to show
  const level = outdoor ? 0 : (o.level ?? 0);
  const x: Target[] = [];
  const y: Target[] = [];
  for (const s of m.spaces) {
    if (ignore.has(s.id)) continue;
    const lv = levelsOf(s);
    if (lv.length ? !lv.includes(level) : level !== 0) continue;
    const [x0, y0, x1, y1] = bounds(spaceCorners(s));
    for (const v of [x0, (x0 + x1) / 2, x1]) x.push({ v, lo: y0, hi: y1, with: "space" });
    for (const v of [y0, (y0 + y1) / 2, y1]) y.push({ v, lo: x0, hi: x1, with: "space" });
  }
  for (const b of m.buildings) {
    const [bx, by, bw, bd] = b.rect;
    for (const v of [bx, bx + bw]) x.push({ v, lo: by, hi: by + bd, with: "building" });
    for (const v of [by, by + bd]) y.push({ v, lo: bx, hi: bx + bw, with: "building" });
  }
  const o2 = m.plot.outline;
  for (let i = 0; i < o2.length; i++) {
    const p = o2[i]!;
    const q = o2[(i + 1) % o2.length]!;
    if (Math.abs(p[0] - q[0]) < 1e-6)
      x.push({ v: p[0], lo: Math.min(p[1], q[1]), hi: Math.max(p[1], q[1]), with: "plot" });
    if (Math.abs(p[1] - q[1]) < 1e-6)
      y.push({ v: p[1], lo: Math.min(p[0], q[0]), hi: Math.max(p[0], q[0]), with: "plot" });
  }
  return { x, y };
}

interface AxisPick {
  shift: number;
  target: Target | null;
  grid: boolean;
}

/**
 * The shift that lines one of the `features` (positions of the moving thing on this axis; the first is its
 * left / top edge) up with a target; with none in reach, the first one (the left / top edge) goes to the grid.
 */
function pickAxis(
  features: number[],
  list: Target[],
  grid: number,
  range: number,
  off: boolean,
): AxisPick {
  let best: AxisPick | null = null;
  if (!off)
    for (const f of features)
      for (const t of list) {
        const d = t.v - f;
        if (Math.abs(d) <= range && (!best || Math.abs(d) < Math.abs(best.shift)))
          best = { shift: d, target: t, grid: false };
      }
  if (best) return best;
  if (grid > 0) {
    const f = features[0];
    if (f !== undefined)
      return { shift: Math.round(f / grid) * grid - f, target: null, grid: true };
  }
  return { shift: 0, target: null, grid: false };
}

function guideFor(axis: "x" | "y", pick: AxisPick, lo: number, hi: number): Guide | null {
  if (!pick.target) return null;
  const t = pick.target;
  return {
    axis,
    at: round(t.v, 3),
    from: Math.min(lo, t.lo),
    to: Math.max(hi, t.hi),
    with: t.with,
  };
}

export interface SnappedRect {
  rect: Rect;
  /** How far the rectangle moved to snap, metres. */
  delta: Vec2;
  guides: Guide[];
}

/**
 * Snap a proposed rectangle (and its rotation): the edge or the centre of its box that is within reach of a
 * neighbour's, a building's or the plot's edge goes there; otherwise its left and top edges go to the grid
 * (never its centre or right edge).
 */
export function snapRect(
  m: VenueModel,
  rect: Rect,
  rotation = 0,
  o: SnapOptions = {},
): SnappedRect {
  const grid = o.grid ?? GRID;
  const range = o.range ?? SNAP_RANGE;
  const [x0, y0, x1, y1] = bounds(corners(rect, rotation));
  const t = targets(m, o);
  const px = pickAxis([x0, (x0 + x1) / 2, x1], t.x, grid, range, Boolean(o.off));
  const py = pickAxis([y0, (y0 + y1) / 2, y1], t.y, grid, range, Boolean(o.off));
  const dx = round(px.shift, 3);
  const dy = round(py.shift, 3);
  const guides: Guide[] = [];
  const gx = guideFor("x", px, y0 + dy, y1 + dy);
  const gy = guideFor("y", py, x0 + dx, x1 + dx);
  if (gx) guides.push(gx);
  if (gy) guides.push(gy);
  return {
    rect: [round(rect[0] + dx, 2), round(rect[1] + dy, 2), rect[2], rect[3]],
    delta: [dx, dy],
    guides,
  };
}

export interface SnappedPoint {
  point: Vec2;
  guides: Guide[];
}

/** Snap one point (a resize handle, a corner being drawn, a path point) the same way. */
export function snapPoint(m: VenueModel, p: Vec2, o: SnapOptions = {}): SnappedPoint {
  const grid = o.grid ?? GRID;
  const range = o.range ?? SNAP_RANGE;
  const t = targets(m, o);
  const px = pickAxis([p[0]], t.x, grid, range, Boolean(o.off));
  const py = pickAxis([p[1]], t.y, grid, range, Boolean(o.off));
  const point: Vec2 = [round(p[0] + px.shift, 2), round(p[1] + py.shift, 2)];
  const guides: Guide[] = [];
  const gx = guideFor("x", px, point[1], point[1]);
  const gy = guideFor("y", py, point[0], point[0]);
  if (gx) guides.push(gx);
  if (gy) guides.push(gy);
  return { point, guides };
}

/** The nearest edge of the plot outline to a point: which edge, how far along it, how far away. */
export function nearestEdge(
  m: VenueModel,
  p: Vec2,
): { edge: number; at: number; distance: number; point: Vec2 } | null {
  const o = m.plot.outline;
  let best: { edge: number; at: number; distance: number; point: Vec2 } | null = null;
  for (let i = 0; i < o.length; i++) {
    const a = o[i]!;
    const b = o[(i + 1) % o.length]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (len * len)));
    const q: Vec2 = [a[0] + t * dx, a[1] + t * dy];
    const distance = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (!best || distance < best.distance)
      best = { edge: i, at: round(t * len, 2), distance, point: q };
  }
  return best;
}

// --- resize and rotate handles --------------------------------------------------------------------

export type Handle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
export const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/**
 * The rectangle after dragging `handle` to the plan point `pointer`. The side or corner opposite the handle
 * stays where it is, also when the space is turned (the pointer is read in the space's own frame). Sides never
 * shrink below 0.5 m.
 */
export function resizeRectByHandle(
  rect: Rect,
  rotation: number,
  handle: Handle,
  pointer: Vec2,
  min = MIN_SIDE,
): Rect {
  const c = rectCentre(rect);
  const a = deg(rotation);
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  // pointer in the space's own frame (origin at its centre, axes along its sides)
  const dx = pointer[0] - c[0];
  const dy = pointer[1] - c[1];
  const qx = dx * cs + dy * sn;
  const qy = -dx * sn + dy * cs;
  let left = -rect[2] / 2;
  let right = rect[2] / 2;
  let top = -rect[3] / 2;
  let bottom = rect[3] / 2;
  if (handle.includes("e")) right = Math.max(qx, left + min);
  if (handle.includes("w")) left = Math.min(qx, right - min);
  if (handle.includes("s")) bottom = Math.max(qy, top + min);
  if (handle.includes("n")) top = Math.min(qy, bottom - min);
  const w = right - left;
  const d = bottom - top;
  const lx = (left + right) / 2;
  const ly = (top + bottom) / 2;
  const cx = c[0] + lx * cs - ly * sn;
  const cy = c[1] + lx * sn + ly * cs;
  return [round(cx - w / 2, 2), round(cy - d / 2, 2), round(w, 2), round(d, 2)];
}

/**
 * The rotation a space takes when its turn handle (above its top edge) is dragged to `pointer`. Steps of `step`
 * degrees (default 5); `step` 0 is free.
 */
export function rotationFromPointer(centre: Vec2, pointer: Vec2, step = 5): number {
  const a = (Math.atan2(pointer[1] - centre[1], pointer[0] - centre[0]) * 180) / Math.PI + 90;
  return normaliseRotation(step > 0 ? Math.round(a / step) * step : a);
}
