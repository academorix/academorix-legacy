/**
 * Realistic pitch geometry (Coach Studio v2, plan §13): everything a renderer needs to paint a
 * ground to scale — regulation line markings, goals with their depth (for nets), hoops, nets
 * across courts, padel glass and mesh walls, volleyball rotation positions, and the mowing
 * stripes of a grass pitch — in metres, in the surface's own coordinates (x along the length
 * from the home end, y across, y down). Colours are not here: they are content in each app's
 * `palette.ts`, so an export matches the screen in light and dark.
 *
 * Built on `SURFACES` (which already carries the line markings every renderer uses); this adds
 * the parts a flat diagram leaves out. Pure and sport-agnostic: a renderer asks for
 * `pitchGeometry(board.surfaceId)` and never branches on a sport's name.
 */
import {
  type SURFACES,
  surface,
  type Ground,
  type Marking,
  type Rect,
  type SurfaceId,
} from "./surfaces";

export type GoalKind = "goal" | "hoop";

export interface GoalGeometry {
  side: "home" | "away";
  kind: GoalKind;
  /** The goal line (goal) or the hoop centre's x (hoop). */
  x: number;
  /** Centre across the width. */
  y: number;
  /** Inside width between the posts (goal) or the backboard width (hoop). */
  width: number;
  /** Net depth behind the line (goal) or the backboard-to-hoop distance (hoop). */
  depth: number;
}

export interface WallGeometry {
  kind: "glass" | "mesh";
  /** A straight run, [x1, y1, x2, y2]. */
  points: readonly [number, number, number, number];
}

export interface CourtNet {
  /** [x1, y1, x2, y2] including the posts outside the court. */
  points: readonly [number, number, number, number];
}

/** A named area inside the ground (volleyball rotation positions 1–6 per side). */
export interface GroundZone {
  id: string;
  side: "home" | "away";
  /** What the zone is called on court ("1" … "6"). */
  label: string;
  rect: Rect;
}

export interface MowingStripes {
  /** Stripes run across the width; this many along the length (always even). */
  count: number;
  /** Width of one stripe in metres. */
  width: number;
}

/** The finish a renderer paints (its colours come from the app's palette). */
export type GroundFinish = "grass" | "wood" | "hard" | "sport";

export interface PitchGeometry {
  surfaceId: SurfaceId;
  ground: Ground;
  finish: GroundFinish;
  /** Playing area length × width in metres (the "105 × 68 m" readout). */
  length: number;
  width: number;
  field: Rect;
  viewBox: Rect;
  /** Line markings inside (and on) the playing area; goals are not lines. */
  lines: readonly Marking[];
  /** Painted line width in metres (regulation maximum for the ground). */
  lineWidth: number;
  goals: readonly GoalGeometry[];
  net: CourtNet | null;
  walls: readonly WallGeometry[];
  zones: readonly GroundZone[];
  stripes: MowingStripes | null;
  /** Penalty / free-throw / service marks as small filled circles (also in `lines`). */
  spots: readonly { x: number; y: number }[];
}

// --- helpers -------------------------------------------------------------------------------

const FINISH: Readonly<Record<Ground, GroundFinish>> = {
  grass: "grass",
  court: "wood",
  hard: "hard",
  indoor: "sport",
};

const LINE_WIDTH: Readonly<Record<Ground, number>> = {
  grass: 0.12,
  court: 0.05,
  hard: 0.05,
  indoor: 0.08,
};

/** A marking lies outside the playing area when it starts behind a goal line (goal frames). */
function outsideField(m: Marking, f: Rect): boolean {
  if (m.kind !== "rect") return false;
  return m.x < f.x - 1e-6 || m.x + m.w > f.x + f.w + 1e-6;
}

const isSpot = (m: Marking): m is Extract<Marking, { kind: "circle" }> =>
  m.kind === "circle" && !!m.fill && m.r <= 0.3;

/** Quarter-circle corner arcs (football, 1 m; scaled down on small pitches). */
function cornerArcs(f: Rect, r: number): Marking[] {
  const R = f.x + f.w;
  const B = f.y + f.h;
  return [
    { kind: "arc", x: f.x, y: f.y, r, start: 0, end: 90 },
    { kind: "arc", x: R, y: f.y, r, start: 90, end: 180 },
    { kind: "arc", x: R, y: B, r, start: 180, end: 270 },
    { kind: "arc", x: f.x, y: B, r, start: 270, end: 360 },
  ];
}

function goalsFrom(s: (typeof SURFACES)[SurfaceId], depth: number): GoalGeometry[] {
  const f = s.field;
  const frames = s.markings.filter(
    (m): m is Extract<Marking, { kind: "rect" }> => m.kind === "rect" && outsideField(m, f),
  );
  return frames.map((m) => {
    const home = m.x < f.x;
    return {
      side: home ? "home" : "away",
      kind: "goal",
      x: home ? f.x : f.x + f.w,
      y: m.y + m.h / 2,
      width: m.h,
      depth,
    } satisfies GoalGeometry;
  });
}

function stripesFor(length: number): MowingStripes {
  const count = Math.max(2, 2 * Math.round(length / 10.5));
  return { count, width: length / count };
}

/** Volleyball positions: front row 2-3-4 (3 m from the net), back row 1-6-5, rotated per side. */
function volleyballZones(f: Rect): GroundZone[] {
  const half = f.w / 2;
  const third = f.h / 3;
  const front = 3;
  // Facing the net from the home side (looking +x), the right hand is +y.
  const home: GroundZone[] = [
    { id: "h1", label: "1", rect: { x: 0, y: 2 * third, w: half - front, h: third } },
    { id: "h6", label: "6", rect: { x: 0, y: third, w: half - front, h: third } },
    { id: "h5", label: "5", rect: { x: 0, y: 0, w: half - front, h: third } },
    { id: "h2", label: "2", rect: { x: half - front, y: 2 * third, w: front, h: third } },
    { id: "h3", label: "3", rect: { x: half - front, y: third, w: front, h: third } },
    { id: "h4", label: "4", rect: { x: half - front, y: 0, w: front, h: third } },
  ].map((z) => ({ ...z, side: "home" as const }));
  const away = home.map((z) => ({
    id: `a${z.label}`,
    side: "away" as const,
    label: z.label,
    rect: {
      x: f.w - z.rect.x - z.rect.w,
      y: f.h - z.rect.y - z.rect.h,
      w: z.rect.w,
      h: z.rect.h,
    },
  }));
  return [...home, ...away];
}

/** Padel: 10 m glass back walls, 4 m glass returns on each side, mesh between. */
function padelWalls(f: Rect): WallGeometry[] {
  const L = f.w;
  const W = f.h;
  return [
    { kind: "glass", points: [0, 0, 0, W] },
    { kind: "glass", points: [L, 0, L, W] },
    { kind: "glass", points: [0, 0, 4, 0] },
    { kind: "glass", points: [0, W, 4, W] },
    { kind: "glass", points: [L - 4, 0, L, 0] },
    { kind: "glass", points: [L - 4, W, L, W] },
    { kind: "mesh", points: [4, 0, L - 4, 0] },
    { kind: "mesh", points: [4, W, L - 4, W] },
  ];
}

/** Basketball: hoop centre 1.575 m from the end line, backboard 1.8 m wide at 1.2 m. */
function hoops(f: Rect): GoalGeometry[] {
  const cy = f.y + f.h / 2;
  return [
    { side: "home", kind: "hoop", x: 1.575, y: cy, width: 1.8, depth: 0.375 },
    { side: "away", kind: "hoop", x: f.w - 1.575, y: cy, width: 1.8, depth: 0.375 },
  ];
}

// --- the table -------------------------------------------------------------------------------

interface Extra {
  goalDepth?: number;
  corner?: number;
  hoops?: boolean;
  net?: CourtNet;
  walls?: boolean;
  zones?: boolean;
  noStripes?: boolean;
}

const EXTRAS: Readonly<Record<SurfaceId, Extra>> = {
  "football-11": { goalDepth: 2, corner: 1 },
  "football-11-half": { goalDepth: 2, corner: 1 },
  "football-11-third": { goalDepth: 2, corner: 1 },
  "football-9": { goalDepth: 1.5, corner: 1 },
  "football-7": { goalDepth: 1.2, corner: 0.75 },
  "football-5": { goalDepth: 1, corner: 0.5 },
  futsal: { goalDepth: 1, corner: 0.25 },
  handball: { goalDepth: 1 },
  "basketball-full": { hoops: true },
  "basketball-half": { hoops: true },
  // Posts 0.914 m outside the doubles sidelines.
  tennis: { net: { points: [11.885, -0.914, 11.885, 11.884] } },
  volleyball: { net: { points: [9, -1, 9, 10] }, zones: true },
  padel: { net: { points: [10, 0, 10, 10] }, walls: true },
  "generic-field": {},
};

const cache = new Map<SurfaceId, PitchGeometry>();

/** The realistic geometry of a surface (any unknown id falls back to the open field). */
export function pitchGeometry(id: string | null | undefined): PitchGeometry {
  const s = surface(id);
  const hit = cache.get(s.id);
  if (hit) return hit;
  const x = EXTRAS[s.id];
  const f = s.field;
  const lines: Marking[] = s.markings.filter((m) => !outsideField(m, f));
  if (x.corner) lines.push(...cornerArcs(f, x.corner));
  const g: PitchGeometry = {
    surfaceId: s.id,
    ground: s.ground,
    finish: FINISH[s.ground],
    length: f.w,
    width: f.h,
    field: f,
    viewBox: s.viewBox,
    lines,
    lineWidth: LINE_WIDTH[s.ground],
    goals: x.hoops ? hoops(f) : x.goalDepth ? goalsFrom(s, x.goalDepth) : [],
    net: x.net ?? null,
    walls: x.walls ? padelWalls(f) : [],
    zones: x.zones ? volleyballZones(f) : [],
    stripes: s.ground === "grass" && !x.noStripes ? stripesFor(f.w) : null,
    spots: lines.filter(isSpot).map((m) => ({ x: m.x, y: m.y })),
  };
  cache.set(s.id, g);
  return g;
}

/** "105 × 68 m" — the size readout in the context bar (numbers only; the app adds words). */
export function pitchSize(id: string | null | undefined): { length: number; width: number } {
  const g = pitchGeometry(id);
  return { length: Math.round(g.length * 100) / 100, width: Math.round(g.width * 100) / 100 };
}

/** The window a board shows, as an SVG viewBox string. */
export const viewBoxAttr = (r: Rect): string => `${r.x} ${r.y} ${r.w} ${r.h}`;

/**
 * A quadratic curve for a pass / run arrow (board metres): bends `bend` × length to the left
 * of the direction of travel. Returns an SVG path and the control point (for the arrow head).
 */
export function curvedArrowPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bend = 0.15,
): { d: string; cx: number; cy: number } {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const cx = mx + dy * bend;
  const cy = my - dx * bend;
  const r = (n: number) => Math.round(n * 100) / 100;
  return { d: `M${r(x1)} ${r(y1)}Q${r(cx)} ${r(cy)} ${r(x2)} ${r(y2)}`, cx: r(cx), cy: r(cy) };
}
