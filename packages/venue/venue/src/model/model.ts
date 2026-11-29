import { z } from "./zod";

import { specKeysOf } from "./kinds";
import { CONTACT_IN_NAME, holdsContact, SPEC_MAX } from "../planning/privacy";

/*
 * The venue model (schema 1): everything the plan and the 3D scene are generated from. ADR 0058.
 *
 * Units are metres. The plan frame: x grows to the right, y grows down the page (as on paper and in
 * SVG). `plot.bearingDeg` says where true north is: the compass bearing of the plan's "up" (0 = north
 * is up). Rectangles are [x, y, width, depth] in that frame.
 *
 * The model holds places only. There is no field for a person, a booking or a count: live state is
 * passed to the view separately and never stored here (D7, L2).
 */

export type Vec2 = [number, number];
/** [x, y, width, depth] in metres, plan frame. */
export type Rect = [number, number, number, number];

export interface GeoPin {
  lat: number;
  lng: number;
}

export interface Plot {
  /** The drawing's extent in metres; the outline sits inside it. */
  size: Vec2;
  /** The plot boundary, a closed polygon (the last point joins the first), clockwise on the plan. */
  outline: Vec2[];
  /** The venue's pin on the map (the sun and the satellite picture need it). */
  pin: GeoPin | null;
  /** Compass bearing of the plan's up, degrees clockwise from true north. */
  bearingDeg: number;
  /** The boundary wall, or none (a fence or nothing). */
  wall: { height: number; thickness: number } | null;
  /** A public road along one edge of the outline (index into the outline's edges). */
  road: { edge: number; width: number } | null;
  /** Landscape: how many palms and shrubs, placed by a seeded generator (same seed, same places). */
  planting: { palms: number; shrubs: number; seed: number } | null;
}

export type OpeningType = "door" | "glass" | "glassfront" | "gap";
export type Side = "N" | "S" | "E" | "W";

export interface Opening {
  /** Side of the building's rectangle on the plan (N = the top edge of the plan). */
  side: Side;
  level: number;
  /** From and to, as fractions 0 to 1 along the side (left to right, top to bottom). */
  a: number;
  b: number;
  type: OpeningType;
  sill?: number;
  head?: number;
}

export interface Level {
  id: string;
  name: string;
  /** What the floor rail shows: G, 1, 2. */
  short: string;
  /** Floor to floor height in metres. */
  height: number;
  /** Enclosed volumes on this level (default: the whole footprint). Absolute plan rectangles. */
  enclose?: Rect[];
  /** Holes in this level's slab (a double-height space below). */
  voids?: Rect[];
  /** An open roof deck on this level. */
  deck?: Rect | null;
}

export interface Building {
  id: string;
  name: string;
  /** Footprint, absolute plan rectangle (schema 1: buildings are rectangles, not rotated). */
  rect: Rect;
  roof: { type: "flat" | "gable"; rise: number };
  levels: Level[];
  cores: { id: string; kind: "stairs" | "lift"; rect: Rect }[];
  openings: Opening[];
}

export interface Space {
  id: string;
  /** The scheduling resource this shape draws (`res_…`), or null while it is not linked. */
  resourceId: string | null;
  name: string;
  /** A kind from the catalogue (`KINDS`); an unknown kind draws as a plain slab with its name. */
  kind: string;
  /** What it is used for, one line ("Football, 7-a-side"). */
  use?: string;
  rect: Rect;
  /** Degrees clockwise on the plan, about the rectangle's centre. Outdoor spaces only in schema 1. */
  rotation: number;
  buildingId: string | null;
  /** Index into the building's levels (null outdoors). */
  level: number | null;
  /** A double-height space: every level it spans (includes `level`). */
  levels?: number[];
  /** A part of another space (a half pitch, a lane): drawn as an outline over its parent. */
  parentId?: string | null;
  /** A whole that is booked through its parts: not clickable itself, its parts are. */
  group?: boolean;
  /** Kind-specific numbers; missing ones take the kind's defaults (`specOf`). */
  spec?: Record<string, number | boolean | number[]>;
}

export interface PathShape {
  id: string;
  width: number;
  points: Vec2[];
}

export interface Gate {
  id: string;
  name: string;
  note?: string;
  /** Edge of the plot outline (edge i runs from point i to point i + 1). */
  edge: number;
  /** Distance from the edge's start to the gate's centre, metres. */
  at: number;
  width: number;
}

export type FixtureKind = "floodlight" | "first-aid" | "defibrillator";
export interface Fixture {
  id: string;
  kind: FixtureKind;
  at: Vec2;
  name?: string;
}

export interface VenueModel {
  schema: 1;
  name: string;
  plot: Plot;
  buildings: Building[];
  spaces: Space[];
  paths: PathShape[];
  gates: Gate[];
  fixtures: Fixture[];
}

// --- the schema (one source of truth for the service and the editor) -----------------------------

const LIMIT = {
  size: 2000,
  text: 80,
  note: 160,
  spaces: 300,
  buildings: 50,
  levels: 12,
  points: 200,
};
const metres = z.number().check(z.gte(-LIMIT.size), z.lte(LIMIT.size));
const positive = z.number().check(z.positive(), z.lte(LIMIT.size));
const vec2 = z.tuple([metres, metres]);
const rect = z.tuple([metres, metres, positive, positive]);
const id = z
  .string()
  .check(
    z.minLength(1),
    z.maxLength(64),
    z.regex(/^[A-Za-z0-9_.:-]+$/, "use letters, digits, - _ . or :"),
  );
const noContact = (v: string) => !holdsContact(v);
/** Free text that names a place: never an email address or a phone number (D7). */
const text = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(LIMIT.text), z.refine(noContact, CONTACT_IN_NAME));
const noteText = z
  .string()
  .check(z.trim(), z.maxLength(LIMIT.note), z.refine(noContact, CONTACT_IN_NAME));
const optionalName = z.optional(
  z.string().check(z.trim(), z.maxLength(LIMIT.text), z.refine(noContact, CONTACT_IN_NAME)),
);

const levelSchema = z.object({
  id,
  name: text,
  short: z.string().check(z.trim(), z.minLength(1), z.maxLength(4)),
  height: z.number().check(z.gte(2), z.lte(30)),
  enclose: z.optional(z.array(rect).check(z.maxLength(20))),
  voids: z.optional(z.array(rect).check(z.maxLength(20))),
  deck: z.optional(z.nullable(rect)),
});

const buildingSchema = z.object({
  id,
  name: text,
  rect,
  roof: z.object({ type: z.enum(["flat", "gable"]), rise: z.number().check(z.gte(0), z.lte(20)) }),
  levels: z.array(levelSchema).check(z.minLength(1), z.maxLength(LIMIT.levels)),
  cores: z._default(
    z.array(z.object({ id, kind: z.enum(["stairs", "lift"]), rect })).check(z.maxLength(20)),
    [],
  ),
  openings: z._default(
    z
      .array(
        z.object({
          side: z.enum(["N", "S", "E", "W"]),
          level: z.number().check(z.int(), z.gte(0), z.lte(LIMIT.levels)),
          a: z.number().check(z.gte(0), z.lte(1)),
          b: z.number().check(z.gte(0), z.lte(1)),
          type: z.enum(["door", "glass", "glassfront", "gap"]),
          sill: z.optional(z.number().check(z.gte(0), z.lte(30))),
          head: z.optional(z.number().check(z.gte(0), z.lte(30))),
        }),
      )
      .check(z.maxLength(200)),
    [],
  ),
});

/** A kind's numbers are sizes, counts and heights: 0 to 1000, so no number that could be a headcount or a phone. */
const specNumber = z.number().check(z.gte(0), z.lte(SPEC_MAX));
const specValue = z.union([specNumber, z.boolean(), z.array(specNumber).check(z.maxLength(64))]);

const spaceObject = z.object({
  id,
  resourceId: z.nullable(z.string().check(z.regex(/^res_[A-Za-z0-9]+$/))),
  name: text,
  kind: z.string().check(z.minLength(1), z.maxLength(32), z.regex(/^[a-z0-9-]+$/)),
  use: z.optional(noteText),
  rect,
  rotation: z._default(z.number().check(z.gte(-360), z.lte(360)), 0),
  buildingId: z.nullable(id),
  level: z.nullable(z.number().check(z.int(), z.gte(0), z.lte(LIMIT.levels))),
  levels: z.optional(
    z
      .array(z.number().check(z.int(), z.gte(0), z.lte(LIMIT.levels)))
      .check(z.maxLength(LIMIT.levels)),
  ),
  parentId: z.optional(z.nullable(id)),
  group: z.optional(z.boolean()),
  spec: z.optional(z.record(z.string().check(z.maxLength(32)), specValue)),
});

/**
 * A space's spec keeps only the keys its kind declares (`specKeysOf`); anything else is dropped on parse, so a
 * stored draft with an old or odd key still reads and the model can never carry a free-form number (D7).
 * `validateForWrite` is the strict version that names the keys instead.
 */
function stripUnknownSpec<T extends { kind: string; spec?: Record<string, unknown> }>(s: T): T {
  if (!s.spec) return s;
  const allowed = new Set(specKeysOf(s.kind));
  const kept = Object.fromEntries(Object.entries(s.spec).filter(([k]) => allowed.has(k)));
  const { spec: _spec, ...rest } = s;
  return (Object.keys(kept).length ? { ...rest, spec: kept } : rest) as T;
}

const spaceSchema = z.pipe(spaceObject, z.transform(stripUnknownSpec));

export const venueModelSchema = z
  .object({
    schema: z.literal(1),
    name: text,
    plot: z.object({
      size: z.tuple([positive, positive]),
      outline: z.array(vec2).check(z.minLength(3), z.maxLength(LIMIT.points)),
      pin: z.nullable(
        z.object({
          lat: z.number().check(z.gte(-90), z.lte(90)),
          lng: z.number().check(z.gte(-180), z.lte(180)),
        }),
      ),
      bearingDeg: z.number().check(z.gte(-360), z.lte(360)),
      wall: z.nullable(
        z.object({
          height: z.number().check(z.gte(0.3), z.lte(10)),
          thickness: z.number().check(z.gte(0.05), z.lte(2)),
        }),
      ),
      road: z.nullable(
        z.object({
          edge: z.number().check(z.int(), z.gte(0)),
          width: z.number().check(z.gte(3), z.lte(60)),
        }),
      ),
      planting: z.nullable(
        z.object({
          palms: z.number().check(z.int(), z.gte(0), z.lte(400)),
          shrubs: z.number().check(z.int(), z.gte(0), z.lte(800)),
          seed: z.number().check(z.int(), z.gte(1), z.lte(2_147_483_647)),
        }),
      ),
    }),
    buildings: z.array(buildingSchema).check(z.maxLength(LIMIT.buildings)),
    spaces: z.array(spaceSchema).check(z.maxLength(LIMIT.spaces)),
    paths: z
      .array(
        z.object({
          id,
          width: z.number().check(z.gte(0.5), z.lte(30)),
          points: z.array(vec2).check(z.minLength(2), z.maxLength(LIMIT.points)),
        }),
      )
      .check(z.maxLength(LIMIT.points)),
    gates: z
      .array(
        z.object({
          id,
          name: text,
          note: z.optional(noteText),
          edge: z.number().check(z.int(), z.gte(0)),
          at: z.number().check(z.gte(0), z.lte(LIMIT.size)),
          width: z.number().check(z.gte(0.8), z.lte(40)),
        }),
      )
      .check(z.maxLength(50)),
    fixtures: z
      .array(
        z.object({
          id,
          kind: z.enum(["floodlight", "first-aid", "defibrillator"]),
          at: vec2,
          name: optionalName,
        }),
      )
      .check(z.maxLength(200)),
  })
  .check(
    z.superRefine((m, ctx) => {
      const issue = (path: (string | number)[], message: string) =>
        ctx.addIssue({ code: "custom", path, message });
      const ids = new Set<string>();
      for (const [i, s] of m.spaces.entries()) {
        if (ids.has(s.id)) issue(["spaces", i, "id"], `two spaces share the id "${s.id}"`);
        ids.add(s.id);
      }
      const resources = new Set<string>();
      for (const [i, s] of m.spaces.entries()) {
        if (s.resourceId) {
          if (resources.has(s.resourceId))
            issue(["spaces", i, "resourceId"], "a resource is drawn by one space only");
          resources.add(s.resourceId);
        }
        if (s.parentId && !ids.has(s.parentId))
          issue(["spaces", i, "parentId"], `no space "${s.parentId}" to be a part of`);
        if (s.buildingId) {
          const b = m.buildings.find((x) => x.id === s.buildingId);
          if (!b) issue(["spaces", i, "buildingId"], `no building "${s.buildingId}"`);
          else {
            if (s.level === null || s.level >= b.levels.length)
              issue(["spaces", i, "level"], `${b.name} has no level ${s.level ?? "(none)"}`);
            for (const k of s.levels ?? [])
              if (k >= b.levels.length)
                issue(["spaces", i, "levels"], `${b.name} has no level ${k}`);
            if (s.rotation % 360 !== 0)
              issue(["spaces", i, "rotation"], "a space inside a building cannot be turned yet");
          }
        } else if (s.level !== null) issue(["spaces", i, "level"], "an outdoor space has no level");
      }
      const bids = new Set<string>();
      for (const [i, b] of m.buildings.entries()) {
        if (bids.has(b.id)) issue(["buildings", i, "id"], `two buildings share the id "${b.id}"`);
        bids.add(b.id);
      }
      const edges = m.plot.outline.length;
      for (const [i, g] of m.gates.entries())
        if (g.edge >= edges) issue(["gates", i, "edge"], `the plot has ${edges} edges`);
      if (m.plot.road && m.plot.road.edge >= edges)
        issue(["plot", "road", "edge"], `the plot has ${edges} edges`);
    }),
  );

export type VenueModelInput = z.input<typeof venueModelSchema>;

/** Parse untrusted input into a model; the error lists every problem with its path. */
export function parseVenueModel(
  input: unknown,
): { ok: true; model: VenueModel } | { ok: false; problems: string[] } {
  const r = venueModelSchema.safeParse(input);
  if (r.success) return { ok: true, model: r.data as VenueModel };
  return {
    ok: false,
    problems: r.error.issues
      .slice(0, 20)
      .map((i) => `${i.path.length ? i.path.join(".") + ": " : ""}${i.message}`),
  };
}

/**
 * The strict parse: the same as `parseVenueModel`, and a spec key its kind does not declare is a problem instead of
 * being dropped quietly. The facilities service does NOT use it on purpose: a stray key in a stored or drafted model
 * is dropped by `parseVenueModel` (D7 still holds: nothing foreign is kept), and a core write must not fail on it.
 * It is here for a caller that wants to tell the person (the editor's import, a test).
 */
export function validateForWrite(
  input: unknown,
): { ok: true; model: VenueModel } | { ok: false; problems: string[] } {
  const r = parseVenueModel(input);
  const extra: string[] = [];
  const spaces = (input as { spaces?: unknown } | null)?.spaces;
  if (Array.isArray(spaces))
    spaces.forEach((s: unknown, i) => {
      const sp = s as { kind?: unknown; spec?: unknown } | null;
      if (!sp || typeof sp.kind !== "string" || !sp.spec || typeof sp.spec !== "object") return;
      const allowed = new Set(specKeysOf(sp.kind));
      for (const k of Object.keys(sp.spec))
        if (!allowed.has(k))
          extra.push(`spaces.${i}.spec.${k}: a ${sp.kind} has no setting "${k}"`);
    });
  if (r.ok && !extra.length) return r;
  return { ok: false, problems: [...(r.ok ? [] : r.problems), ...extra].slice(0, 20) };
}

// --- small helpers every consumer needs --------------------------------------------------------

export const spaceById = (m: VenueModel, spaceId: string) => m.spaces.find((s) => s.id === spaceId);
export const buildingById = (m: VenueModel, buildingId: string) =>
  m.buildings.find((b) => b.id === buildingId);

/** The levels a space occupies (empty outdoors). */
export const levelsOf = (s: Space): number[] =>
  s.buildingId === null || s.level === null ? [] : (s.levels ?? [s.level]);

/** The spaces people can choose: not a group that is booked through its parts. */
export const choosableSpaces = (m: VenueModel) => m.spaces.filter((s) => !s.group);

/** Base height of each level of a building (the ground slab sits at 0.15 m). */
export function levelBases(b: Building, start = 0.15): number[] {
  const out: number[] = [];
  let y = start;
  for (const l of b.levels) {
    out.push(y);
    y += l.height;
  }
  return out;
}

/** Edge i of the outline, from point i to point i + 1 (wrapping). */
export function outlineEdge(m: VenueModel, i: number): [Vec2, Vec2] {
  const o = m.plot.outline;
  return [o[i % o.length]!, o[(i + 1) % o.length]!];
}

/** A gate's two end points on its edge. */
export function gateEnds(m: VenueModel, g: Gate): { a: Vec2; b: Vec2; centre: Vec2; dir: Vec2 } {
  const [p, q] = outlineEdge(m, g.edge);
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  const dir: Vec2 = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
  const at = (d: number): Vec2 => [p[0] + dir[0] * d, p[1] + dir[1] * d];
  return { a: at(g.at - g.width / 2), b: at(g.at + g.width / 2), centre: at(g.at), dir };
}
