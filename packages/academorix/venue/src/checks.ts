import {
  corners,
  pointInPolygon,
  polygonsOverlap,
  rectInside,
  round,
  spaceCorners,
} from "./geometry";
import { kindOf, KINDS, nums, specOf } from "./kinds";
import { markingsOf } from "./markings";
import { levelsOf, type Space, type VenueModel } from "./model";

/*
 * The checks of a venue model (T2 "numbers", run in the Venue bench and in tests): every space the size
 * its rule set says, nothing overlapping unless the data says so (a part over its whole, rooms on
 * different levels), every space inside the plot, every space linked to the schedule, every schedule
 * space placed (D8). Each result says where its number comes from.
 */

export type CheckLevel = "pass" | "warn" | "fail" | "info";
export type CheckTopic = "size" | "overlap" | "bounds" | "link" | "kind" | "level";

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
