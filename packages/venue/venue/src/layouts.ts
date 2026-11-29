import type { MarkOp } from "./markings";
import type { Vec2 } from "./model";

/*
 * Where things stand inside a space of one kind, as pure numbers in metres from the space's top-left corner
 * (before its rotation). The markings (plan and painted floor) and the 3D builders both read these, so a
 * line and the post that belongs to it can never disagree. No three.js, no React, no clock, no randomness.
 */

export type Box = [number, number, number, number];

/** One lane of an athletics track, World Athletics: 1.22 m. */
export const LANE = 1.22;
/** Volleyball court, FIVB: 18 x 9 m; net 2.43 m (men), posts 1 m outside the sidelines. */
export const VOLLEYBALL = { length: 18, width: 9, attack: 3, net: 2.43, post: 1 };
/** Handball court, IHF: 40 x 20 m; goal 3 x 2 m; goal area 6 m, free-throw line 9 m, penalty 7 m. */
export const HANDBALL = {
  length: 40,
  width: 20,
  goal: 3,
  goalHeight: 2,
  goalDepth: 1,
  area: 6,
  free: 9,
  penalty: 7,
  keeper: 4,
};
/** The floor-exercise area of a gymnastics hall, FIG: 12 x 12 m. */
export const FLOOR = 12;
/** A parking bay and the aisle between two rows of bays. */
export const BAY = { w: 2.5, d: 5, aisle: 6 };

const clampBox = (cx: number, cy: number, l: number, w: number, W: number, D: number): Box => {
  const L = Math.min(l, W);
  const H = Math.min(w, D);
  return [cx - L / 2, cy - H / 2, L, H];
};

// ---- volleyball and handball ------------------------------------------------------------------------

export const volleyballCourt = (w: number, d: number): Box =>
  clampBox(w / 2, d / 2, VOLLEYBALL.length, VOLLEYBALL.width, w, d);
export const handballCourt = (w: number, d: number): Box =>
  clampBox(w / 2, d / 2, HANDBALL.length, HANDBALL.width, w, d);

// ---- gymnastics hall --------------------------------------------------------------------------------

export interface GymItem {
  kind: "beam" | "bars" | "vault-runway" | "vault-table";
  rect: Box;
}
export interface GymLayout {
  floor: Box;
  items: GymItem[];
}

export function gymLayout(w: number, d: number): GymLayout {
  const fs = Math.max(4, Math.min(FLOOR, w - 2, d - 2));
  const fcx = w >= 26 ? w * 0.34 : w / 2;
  const floor: Box = [fcx - fs / 2, d / 2 - fs / 2, fs, fs];
  const items: GymItem[] = [];
  const x0 = floor[0] + floor[2] + 2;
  const room = w - 1 - x0;
  if (room >= 6) {
    const mid = x0 + room / 2;
    const rows = [d / 2 - d * 0.28, d / 2, d / 2 + d * 0.28];
    items.push({ kind: "beam", rect: [mid - 2.5, rows[0]! - 0.3, 5, 0.6] });
    items.push({ kind: "bars", rect: [mid - 1.2, rows[1]! - 0.7, 2.4, 1.4] });
    const run = Math.max(4, Math.min(25, room - 3.4));
    const rx = x0 + 0.5;
    items.push({ kind: "vault-runway", rect: [rx, rows[2]! - 0.5, run, 1] });
    items.push({ kind: "vault-table", rect: [rx + run, rows[2]! - 0.6, 1.2, 1.2] });
  }
  return { floor, items };
}

// ---- multi-use hall: several court line sets in different colours ----------------------------------

export interface CourtSet {
  key: "futsal" | "basketball" | "volleyball" | "badminton";
  /** Marking colour key: set1 .. set4 (painted white, yellow, blue, red). */
  c: "set1" | "set2" | "set3" | "set4";
  rect: Box;
}

/** Court sizes that fit in the hall are drawn, centred, each in its own colour (badminton across the hall). */
export function multiUseSets(w: number, d: number): CourtSet[] {
  const out: CourtSet[] = [];
  const cx = w / 2;
  const cy = d / 2;
  if (w >= 40 && d >= 20) out.push({ key: "futsal", c: "set4", rect: [cx - 20, cy - 10, 40, 20] });
  if (w >= 28 && d >= 15)
    out.push({ key: "basketball", c: "set1", rect: [cx - 14, cy - 7.5, 28, 15] });
  if (w >= 18 && d >= 9)
    out.push({
      key: "volleyball",
      c: "set2",
      rect: [
        cx - VOLLEYBALL.length / 2,
        cy - VOLLEYBALL.width / 2,
        VOLLEYBALL.length,
        VOLLEYBALL.width,
      ],
    });
  if (d >= 13.4 && w >= 6.1)
    out.push({ key: "badminton", c: "set3", rect: [cx - 3.05, cy - 6.7, 6.1, 13.4] });
  return out;
}

// ---- track ----------------------------------------------------------------------------------------------

export interface TrackLayout {
  mode: "straight" | "oval";
  lanes: number;
  /** Straight: the lanes' box (x0, y0, length, width). Oval: the bounding box of the outer lane. */
  box: Box;
  /** Oval only: centre, length of each straight and the inner radius (to the inside edge of lane 1). */
  cx: number;
  cy: number;
  straight: number;
  rIn: number;
}

/** Lanes come from the space's width at 1.22 m each (at most 8, or the spec's number); an oval when it is wide. */
export function trackLayout(w: number, d: number, maxLanes = 0): TrackLayout {
  const cap = maxLanes > 0 ? Math.floor(maxLanes) : 8;
  const cx = w / 2;
  const cy = d / 2;
  if (d >= 30 && w >= d) {
    const rOut = d / 2 - 1;
    const lanes = Math.min(cap, Math.max(0, Math.floor((rOut - 8) / LANE)));
    if (lanes >= 2) {
      const rIn = rOut - lanes * LANE;
      const straight = Math.max(0, w - 2 * rOut - 2);
      return {
        mode: "oval",
        lanes,
        box: [cx - straight / 2 - rOut, cy - rOut, straight + 2 * rOut, 2 * rOut],
        cx,
        cy,
        straight,
        rIn,
      };
    }
  }
  const lanes = Math.max(1, Math.min(cap, Math.floor(d / LANE)));
  const width = lanes * LANE;
  return {
    mode: "straight",
    lanes,
    box: [0, (d - width) / 2, w, width],
    cx,
    cy,
    straight: w,
    rIn: 0,
  };
}

/** The centre line of lane k (0 is the inside lane) as a closed loop of points (oval only), metres. */
export function ovalLoop(t: TrackLayout, radius: number, segments = 28): Vec2[] {
  const pts: Vec2[] = [];
  const x1 = t.cx + t.straight / 2;
  const x0 = t.cx - t.straight / 2;
  // right end: from the top (-90 deg) round to the bottom (+90 deg), then the left end back to the top
  for (let i = 0; i <= segments; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / segments;
    pts.push([x1 + Math.cos(a) * radius, t.cy + Math.sin(a) * radius]);
  }
  for (let i = 0; i <= segments; i++) {
    const a = Math.PI / 2 + (Math.PI * i) / segments;
    pts.push([x0 + Math.cos(a) * radius, t.cy + Math.sin(a) * radius]);
  }
  return pts;
}

/** Distance from a point to the track's centre line segment (the straights' span), for painting the floor. */
export function ovalDistance(t: TrackLayout, x: number, y: number): number {
  const x0 = t.cx - t.straight / 2;
  const x1 = t.cx + t.straight / 2;
  const nx = Math.min(x1, Math.max(x0, x));
  return Math.hypot(x - nx, y - t.cy);
}

/** Seven-segment strokes of a digit 0 to 9, drawn as plain lines so the plan and the floor both show it. */
const SEGS: Record<number, string> = {
  0: "abcdef",
  1: "bc",
  2: "abged",
  3: "abgcd",
  4: "fgbc",
  5: "afgcd",
  6: "afgedc",
  7: "abc",
  8: "abcdefg",
  9: "abcdfg",
};
export function digitOps(n: number, x: number, y: number, h: number, w = h * 0.55): MarkOp[] {
  const ops: MarkOp[] = [];
  const hh = h / 2;
  const pt = (px: number, py: number): Vec2 => [x + px * w, y + py * hh];
  const seg: Record<string, [Vec2, Vec2]> = {
    a: [pt(-0.5, -1), pt(0.5, -1)],
    b: [pt(0.5, -1), pt(0.5, 0)],
    c: [pt(0.5, 0), pt(0.5, 1)],
    d: [pt(-0.5, 1), pt(0.5, 1)],
    e: [pt(-0.5, 0), pt(-0.5, 1)],
    f: [pt(-0.5, -1), pt(-0.5, 0)],
    g: [pt(-0.5, 0), pt(0.5, 0)],
  };
  const digits = String(Math.max(0, Math.floor(n)));
  const gap = w * 1.5;
  [...digits].forEach((ch, i) => {
    const off = (i - (digits.length - 1) / 2) * gap;
    for (const s of SEGS[Number(ch)] ?? "") {
      const [a, b] = seg[s]!;
      ops.push({
        t: "line",
        pts: [
          [a[0] + off, a[1]],
          [b[0] + off, b[1]],
        ],
        w: Math.max(0.05, h * 0.09),
        c: "num",
      });
    }
  });
  return ops;
}

// ---- car park ---------------------------------------------------------------------------------------

export interface CarParkLayout {
  /** Each row of bays: top edge, and which way its bays open (1 = towards the bottom of the plan). */
  rows: { y: number; open: 1 | -1 }[];
  /** Bays per row and the left edge of the first bay. */
  cols: number;
  x0: number;
  /** Aisles between the rows: top and height. */
  aisles: { y: number; h: number }[];
  bays: number;
}

/** Bays of 2.5 x 5 m in back-to-back rows with a 6 m aisle: a block of two rows and an aisle is 16 m deep. */
export function carParkLayout(w: number, d: number): CarParkLayout {
  const cols = Math.max(1, Math.floor((w - 1) / BAY.w));
  const x0 = (w - cols * BAY.w) / 2;
  const block = BAY.d * 2 + BAY.aisle;
  const rows: CarParkLayout["rows"] = [];
  const aisles: CarParkLayout["aisles"] = [];
  if (d >= block - 0.01) {
    const blocks = Math.max(1, Math.floor(d / block));
    const slack = (d - blocks * block) / 2;
    for (let b = 0; b < blocks; b++) {
      const y = slack + b * block;
      rows.push({ y, open: 1 }, { y: y + BAY.d + BAY.aisle, open: -1 });
      aisles.push({ y: y + BAY.d, h: BAY.aisle });
    }
  } else if (d >= BAY.d + 1) {
    const y = Math.max(0, (d - BAY.d - Math.min(BAY.aisle, d - BAY.d)) / 2);
    rows.push({ y, open: 1 });
    aisles.push({ y: y + BAY.d, h: Math.min(BAY.aisle, d - y - BAY.d) });
  }
  return { rows, cols, x0, aisles, bays: rows.length * cols };
}

// ---- stand --------------------------------------------------------------------------------------------

export interface StandLayout {
  /** 0 and 1: tiers rise along the plan's vertical (the front is the top for 0, the bottom for 1); 2 and 3: along the horizontal. */
  facing: number;
  tiers: number;
  /** Length of the rows and the depth of one tier, metres. */
  along: number;
  tread: number;
  riser: number;
}

export function standLayout(w: number, d: number, tiers = 0, facing = 0): StandLayout {
  const f = Math.min(3, Math.max(0, Math.floor(facing)));
  const vertical = f <= 1;
  const depth = vertical ? d : w;
  const n = tiers > 0 ? Math.floor(tiers) : Math.min(12, Math.max(2, Math.round(depth / 0.85)));
  return { facing: f, tiers: n, along: vertical ? w : d, tread: depth / n, riser: 0.4 };
}
