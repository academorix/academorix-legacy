import {
  corners,
  pointInPolygon,
  polygonsOverlap,
  rectInside,
  round,
  spaceCorners,
} from "../model/geometry";
import { kindOf, KINDS, nums, specOf } from "../model/kinds";
import { markingsOf } from "../model/markings";
import {
  gateEnds,
  levelsOf,
  outlineEdge,
  type Space,
  type Vec2,
  type VenueModel,
} from "../model/model";

/*
 * The checks of a venue model (T2 "numbers", run in the Venue bench and in tests): every space the size
 * its rule set says, nothing overlapping unless the data says so (a part over its whole, rooms on
 * different levels), every space inside the plot, every space linked to the schedule, every schedule
 * space placed (D8). Each result says where its number comes from.
 */

export type CheckLevel = "pass" | "warn" | "fail" | "info";
export type CheckTopic =
  | "size"
  | "overlap"
  | "bounds"
  | "link"
  | "kind"
  | "level"
  | "path"
  | "gate"
  | "fixture";

export interface CheckResult {
  topic: CheckTopic;
  level: CheckLevel;
  spaceId: string | null;
  message: string;
}

export interface ScheduleSpace {
  id: string;
  name: string;
  kind: string;
}

const fmt = (v: number) => `${round(v, 2)}`;
const fmtWD = (w: number, d: number) => `${fmt(w)} x ${fmt(d)} m`;

function sizeCheck(s: Space): CheckResult | null {
  const k = kindOf(s.kind);
  const [, , w, d] = s.rect;
  if (s.kind === "pool-hall") {
    const [, , pw = 0, ph = 0] = nums(specOf(s), "pool");
    const lanes = Number(specOf(s).lanes ?? 0) || 1;
    const lane = ph / lanes;
    const ok = Math.abs(pw - 25) <= 0.05;
    return {
      topic: "size",
      level: ok ? "pass" : "warn",
      spaceId: s.id,
      message: ok
        ? `${s.name}: basin ${fmt(pw)} m long, ${lanes} lanes of ${fmt(lane)} m (World Aquatics short course 25 m${lane >= 2.5 - 0.01 ? ", competition lanes" : "; competition lanes are 2.5 m"})`
        : `${s.name}: basin ${fmt(pw)} m long; a short-course pool is 25 m (World Aquatics)`,
    };
  }
  const rule = k.rule;
  if (!rule) {
    if (
      k === KINDS[s.kind] &&
      (k.group === "outdoor" || s.kind === "mat-hall" || s.kind === "gymnastics")
    )
      return {
        topic: "size",
        level: "info",
        spaceId: s.id,
        message: `${s.name}: ${fmtWD(w, d)}; ${k.label.toLowerCase()} size is set in your rule set`,
      };
    return null;
  }
  // Courts can lie either way round: compare the long side with the long side.
  const [L, S] = w >= d ? [w, d] : [d, w];
  const within = (v: number, r: number | [number, number]) =>
    Array.isArray(r)
      ? v >= r[0] - rule.tol && v <= r[1] + rule.tol
      : rule.kind === "exact"
        ? Math.abs(v - r) <= rule.tol
        : v >= r - rule.tol;
  const ok = within(L, rule.w) && within(S, rule.d);
  const want = Array.isArray(rule.w)
    ? `${rule.w[0]} to ${rule.w[1]} m by ${(rule.d as [number, number])[0]} to ${(rule.d as [number, number])[1]} m`
    : `${rule.kind === "min" ? "at least " : ""}${fmtWD(rule.w, rule.d as number)}`;
  const lines = markingsOf(s).lines;
  const linesTxt = lines && rule.kind !== "exact" ? `, lines ${fmtWD(lines[2], lines[3])}` : "";
  return {
    topic: "size",
    level: ok ? "pass" : "fail",
    spaceId: s.id,
    message: `${s.name}: ${fmtWD(w, d)}${linesTxt}; ${rule.source} ${want} (${rule.note})`,
  };
}

/** Do two spaces share floor on purpose (a part over its whole, a group over its parts)? */
function related(m: VenueModel, a: Space, b: Space): boolean {
  if (a.parentId === b.id || b.parentId === a.id) return true;
  if (a.parentId && a.parentId === b.parentId) return false;
  return false;
}

/** Which floor a space stands on: "ground" outdoors and on a building's ground level, else building:level. */
function floorKeys(s: Space): string[] {
  // A double-height space stands on its lowest level; above it is open air, not floor.
  const k = levelsOf(s)[0];
  if (k === undefined || k === 0) return ["ground"];
  return [`${s.buildingId}:${k}`];
}

/** Outdoor places you play on: a pitch, a court or a track (not a stand, a canopy, a car park or a part). */
function isPlayArea(s: Space): boolean {
  const k = KINDS[s.kind];
  return (
    !!k &&
    !s.buildingId &&
    !s.parentId &&
    k.group === "outdoor" &&
    s.kind !== "stand" &&
    s.kind !== "canopy"
  );
}

/** A path's centre line stretched by half the path's width on each side: one rectangle per straight piece. */
function pathBands(p: { width: number; points: Vec2[] }): (Vec2[] | null)[] {
  const out: (Vec2[] | null)[] = [];
  const h = p.width / 2;
  for (let i = 0; i + 1 < p.points.length; i++) {
    const [x0, y0] = p.points[i]!;
    const [x1, y1] = p.points[i + 1]!;
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1e-6) {
      out.push(null);
      continue;
    }
    const nx = (-(y1 - y0) / len) * h;
    const ny = ((x1 - x0) / len) * h;
    out.push([
      [x0 + nx, y0 + ny],
      [x1 + nx, y1 + ny],
      [x1 - nx, y1 - ny],
      [x0 - nx, y0 - ny],
    ]);
  }
  return out;
}

/** How far a gate's opening reaches in from the plot's edge, metres (clear room to walk through). */
const GATE_CLEAR = 1;

/** Is the point inside a convex polygon by more than `eps` metres (on its edge is not inside)? */
function strictlyInside(pt: Vec2, poly: Vec2[], eps: number): boolean {
  if (!pointInPolygon(pt, poly, 1e-9)) return false;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    if (Math.abs(((pt[0] - p[0]) * (q[1] - p[1]) - (pt[1] - p[1]) * (q[0] - p[0])) / len) <= eps)
      return false;
  }
  return true;
}

/**
 * Paths, gates and fixtures against the rest (E9). A pitch's or court's run-off is its own rectangle (the
 * rule sets in `kinds.ts` size the rectangle with its clear zone), so a path may touch it and never cross it.
 */
function placedObjectChecks(m: VenueModel): CheckResult[] {
  const out: CheckResult[] = [];
  const outline = m.plot.outline;
  // (a) a run-off against a path
  for (const s of m.spaces) {
    if (!isPlayArea(s)) continue;
    const pts = spaceCorners(s);
    for (const p of m.paths) {
      const hit = pathBands(p).flatMap((band, i) =>
        band && polygonsOverlap(pts, band) ? [i] : [],
      );
      if (!hit.length) continue;
      // A path that comes up to a space and stops inside it leads to it: said, not failed. Crossing is a fail.
      const last = p.points.length - 1;
      const startsIn = strictlyInside(p.points[0]!, pts, 0);
      const endsIn = strictlyInside(p.points[last]!, pts, 0);
      const leadsTo =
        startsIn !== endsIn && hit.every((i) => (startsIn ? i === 0 : i === last - 1));
      out.push({
        topic: "path",
        level: leadsTo ? "warn" : "fail",
        spaceId: s.id,
        message: leadsTo
          ? `The path ${p.id} ends inside ${s.name}'s run-off`
          : `${s.name}'s run-off crosses the path ${p.id}`,
      });
    }
  }
  // (c) a path or a gate inside the plot
  for (const p of m.paths)
    if (!p.points.every((pt) => pointInPolygon(pt, outline)))
      out.push({
        topic: "bounds",
        level: "fail",
        spaceId: null,
        message: `The path ${p.id} crosses the plot's edge`,
      });
  for (const g of m.gates) {
    if (g.edge >= outline.length) continue;
    const [a, b] = outlineEdge(m, g.edge);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (g.at - g.width / 2 < -0.02 || g.at + g.width / 2 > len + 0.02)
      out.push({
        topic: "bounds",
        level: "fail",
        spaceId: null,
        message: `The gate ${g.name} runs past the end of its edge of the plot`,
      });
  }
  // (b) nothing stands on a gate's opening
  for (const g of m.gates) {
    if (g.edge >= outline.length) continue;
    const { a, b, dir } = gateEnds(m, g);
    const nx = -dir[1] * GATE_CLEAR;
    const ny = dir[0] * GATE_CLEAR;
    const opening: Vec2[] = [
      [a[0] + nx, a[1] + ny],
      [b[0] + nx, b[1] + ny],
      [b[0] - nx, b[1] - ny],
      [a[0] - nx, a[1] - ny],
    ];
    for (const s of m.spaces)
      if (polygonsOverlap(spaceCorners(s), opening))
        out.push({
          topic: "gate",
          level: "fail",
          spaceId: s.id,
          message: `${s.name} stands on the opening of ${g.name}`,
        });
    for (const bd of m.buildings)
      if (polygonsOverlap(corners(bd.rect), opening))
        out.push({
          topic: "gate",
          level: "fail",
          spaceId: null,
          message: `The building ${bd.name} stands on the opening of ${g.name}`,
        });
  }
  // (d) fixtures stand outside a pitch or court (a floodlight mast may stand on its edge)
  const kindWord: Record<string, string> = {
    floodlight: "floodlight mast",
    "first-aid": "first-aid point",
    defibrillator: "defibrillator",
  };
  for (const f of m.fixtures)
    for (const s of m.spaces) {
      if (!isPlayArea(s)) continue;
      if (strictlyInside(f.at, spaceCorners(s), 0.05))
        out.push({
          topic: "fixture",
          level: "fail",
          spaceId: s.id,
          message: `${f.name ?? `The ${kindWord[f.kind] ?? f.kind} ${f.id}`} stands inside ${s.name}`,
        });
    }
  return out;
}

export function checkVenue(m: VenueModel, schedule: ScheduleSpace[] | null = null): CheckResult[] {
  const out: CheckResult[] = [];
  // sizes and kinds
  for (const s of m.spaces) {
    if (!KINDS[s.kind])
      out.push({
        topic: "kind",
        level: "info",
        spaceId: s.id,
        message: `${s.name}: kind "${s.kind}" is not in the library yet; it draws as a plain slab with its name`,
      });
    else if (!kindOf(s.kind).drawn)
      out.push({
        topic: "kind",
        level: "info",
        spaceId: s.id,
        message: `${s.name}: ${kindOf(s.kind).label} has no 3D builder yet; it draws as a plain slab with its name`,
      });
    const c = sizeCheck(s);
    if (c) out.push(c);
  }
  // overlaps
  const solid = m.spaces;
  for (let i = 0; i < solid.length; i++)
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i]!;
      const b = solid[j]!;
      if (related(m, a, b)) continue;
      const fa = floorKeys(a);
      if (!floorKeys(b).some((f) => fa.includes(f))) continue;
      // Rooms of one building stacked on different levels never meet; same building, same level do.
      if (polygonsOverlap(spaceCorners(a), spaceCorners(b)))
        out.push({
          topic: "overlap",
          level: "fail",
          spaceId: a.id,
          message: `${a.name} overlaps ${b.name}`,
        });
    }
  // outdoor spaces against building footprints
  for (const s of m.spaces) {
    if (s.buildingId) continue;
    for (const b of m.buildings)
      if (polygonsOverlap(spaceCorners(s), corners(b.rect)))
        out.push({
          topic: "overlap",
          level: "fail",
          spaceId: s.id,
          message: `${s.name} runs into the building ${b.name}`,
        });
  }
  // paths, gates and fixtures (E9)
  out.push(...placedObjectChecks(m));
  // inside the plot, inside its building, a part inside its whole
  for (const s of m.spaces) {
    const pts = spaceCorners(s);
    if (!pts.every((p) => pointInPolygon(p, m.plot.outline)))
      out.push({
        topic: "bounds",
        level: "fail",
        spaceId: s.id,
        message: `${s.name} crosses the plot's edge`,
      });
    if (s.buildingId) {
      const b = m.buildings.find((x) => x.id === s.buildingId);
      if (b && !rectInside(s.rect, b.rect))
        out.push({
          topic: "bounds",
          level: "fail",
          spaceId: s.id,
          message: `${s.name} is not inside ${b.name}`,
        });
    }
    if (s.parentId) {
      const p = m.spaces.find((x) => x.id === s.parentId);
      if (p && !pts.every((q) => pointInPolygon(q, spaceCorners(p), 0.05)))
        out.push({
          topic: "bounds",
          level: "fail",
          spaceId: s.id,
          message: `${s.name} is not inside ${p.name}`,
        });
    }
  }
  for (const b of m.buildings)
    if (!corners(b.rect).every((p) => pointInPolygon(p, m.plot.outline)))
      out.push({
        topic: "bounds",
        level: "fail",
        spaceId: null,
        message: `The building ${b.name} crosses the plot's edge`,
      });
  // links to the schedule
  for (const s of m.spaces)
    if (!s.resourceId && !s.group)
      out.push({
        topic: "link",
        level: "info",
        spaceId: s.id,
        message: `${s.name} is not linked to a space in the schedule yet`,
      });
  if (schedule) {
    const linked = new Set(m.spaces.map((s) => s.resourceId).filter(Boolean));
    for (const r of schedule)
      if (!linked.has(r.id))
        out.push({
          topic: "link",
          level: "warn",
          spaceId: null,
          message: `${r.name} is in the schedule and not placed yet`,
        });
    const known = new Set(schedule.map((r) => r.id));
    for (const s of m.spaces)
      if (s.resourceId && !known.has(s.resourceId))
        out.push({
          topic: "link",
          level: "warn",
          spaceId: s.id,
          message: `${s.name} is linked to a schedule space that no longer exists`,
        });
  }
  return out;
}

/** Counts of a list of results by level. */
export function tally(results: CheckResult[]): Record<CheckLevel, number> {
  const t: Record<CheckLevel, number> = { pass: 0, warn: 0, fail: 0, info: 0 };
  for (const r of results) t[r.level]++;
  return t;
}
