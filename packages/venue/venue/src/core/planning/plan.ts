import { rectCentre } from "../model/geometry";
import { kindOf } from "../model/kinds";
import { markingsOf, type MarkOp } from "../model/markings";
import { gateEnds, levelsOf, type Rect, type Vec2, type VenueModel } from "../model/model";

/*
 * The flat Plan, as data: what to draw for one level of a venue, in metres. A renderer (an SVG in the
 * console, a canvas on a phone) only maps metres to its pixels. Each space carries the transform that
 * turns its own frame (origin at its top-left, before rotation) into the plan's.
 */

export interface PlanSpace {
  id: string;
  name: string;
  kind: string;
  tint: string;
  rect: Rect;
  rotation: number;
  centre: Vec2;
  marks: MarkOp[];
  /** A part (half pitch) drawn as an outline over its whole. */
  part: boolean;
  /** A whole booked through its parts: drawn, but its parts are what people choose. */
  group: boolean;
  /** SVG transform from the space's frame into the plan's. */
  transform: string;
}

export interface PlanDrawing {
  size: Vec2;
  outline: Vec2[];
  paths: { id: string; width: number; points: Vec2[] }[];
  gates: { id: string; name: string; a: Vec2; b: Vec2; centre: Vec2 }[];
  buildings: { id: string; name: string; rect: Rect; levels: number }[];
  spaces: PlanSpace[];
  /** The level shown; the floor rail lists the building levels. */
  level: number;
  levels: { index: number; short: string; name: string }[];
}

const fix = (v: number) => Math.round(v * 1000) / 1000;

export function planDrawing(m: VenueModel, level = 0): PlanDrawing {
  const multi = m.buildings.find((b) => b.levels.length > 1) ?? null;
  const spaces: PlanSpace[] = [];
  for (const s of m.spaces) {
    const lv = levelsOf(s);
    const onLevel = lv.length ? lv.includes(level) : level === 0;
    if (!onLevel) continue;
    const parent = s.parentId ? m.spaces.find((x) => x.id === s.parentId) : undefined;
    const centre = rectCentre(s.rect);
    spaces.push({
      id: s.id,
      name: s.name,
      kind: s.kind,
      tint: kindOf(parent ? parent.kind : s.kind).tint,
      rect: s.rect,
      rotation: s.rotation,
      centre,
      marks: parent ? [] : markingsOf(s).ops,
      part: Boolean(parent),
      group: Boolean(s.group),
      transform: `translate(${fix(centre[0])} ${fix(centre[1])}) rotate(${fix(s.rotation)}) translate(${fix(-s.rect[2] / 2)} ${fix(-s.rect[3] / 2)})`,
    });
  }
  // wholes first, parts over them
  spaces.sort((a, b) => Number(a.part) - Number(b.part));
  return {
    size: m.plot.size,
    outline: m.plot.outline,
    paths: m.paths.map((p) => ({ id: p.id, width: p.width, points: p.points })),
    gates: m.gates.map((g) => ({ id: g.id, name: g.name, ...gateEnds(m, g) })),
    buildings: m.buildings.map((b) => ({
      id: b.id,
      name: b.name,
      rect: b.rect,
      levels: b.levels.length,
    })),
    spaces,
    level,
    levels: multi ? multi.levels.map((l, index) => ({ index, short: l.short, name: l.name })) : [],
  };
}
