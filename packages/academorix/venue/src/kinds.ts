import type { Space } from "./model";

/*
 * The library of space kinds. A kind gives a dropped space its standard size, its markings and its
 * 3D builder, and the size rule a check compares it with. Sizes come from named rule sets (the
 * figures of the Planner brief, 16 Nov 2026); a kind with no rule says "set in your rule set".
 */

export type SpecValue = number | boolean | number[];
export type Spec = Record<string, SpecValue>;

export interface SizeRule {
  /** exact: the space is this size; min: at least this size (a court with its clear zone); range: within. */
  kind: "exact" | "min" | "range";
  w: number | [number, number];
  d: number | [number, number];
  /** Tolerance in metres. */
  tol: number;
  source: string;
  note: string;
}

export interface KindInfo {
  key: string;
  label: string;
  group: "outdoor" | "indoor" | "zone" | "part";
  /** The size a dropped space takes (metres). */
  standard: [number, number];
  rule: SizeRule | null;
  defaults: Spec;
  /** It has its own 3D builder (otherwise a plain slab with its name). */
  drawn: boolean;
  /** Plan colour (hex) for the ground of the space. */
  tint: string;
  /** Height of its click volume and label anchor, metres. */
  hitHeight: number;
}

const k = (info: KindInfo): KindInfo => info;

export const KINDS: Record<string, KindInfo> = {
  football: k({
    key: "football",
    label: "Football pitch",
    group: "outdoor",
    standard: [60, 40],
    rule: null,
    defaults: {
      inset: 1.4,
      circle: 4.5,
      box: [9, 18],
      goal: [0.8, 5],
      masts: 4,
      mastHeight: 15,
      lit: true,
    },
    drawn: true,
    tint: "#3f7a46",
    hitHeight: 3,
  }),
  futsal: k({
    key: "futsal",
    label: "Futsal and 5-a-side",
    group: "outdoor",
    standard: [40, 20],
    rule: {
      kind: "range",
      w: [25, 42],
      d: [16, 25],
      tol: 0.05,
      source: "FIFA futsal laws",
      note: "pitch 25 to 42 m by 16 to 25 m; 40 x 20 m is the usual size",
    },
    defaults: {
      inset: 0.4,
      circle: 3,
      box: [5, 10],
      goal: [0.8, 3],
      masts: 2,
      mastHeight: 11,
      lit: true,
    },
    drawn: true,
    tint: "#3f7a46",
    hitHeight: 3,
  }),
  padel: k({
    key: "padel",
    label: "Padel court",
    group: "outdoor",
    standard: [20, 10],
    rule: {
      kind: "exact",
      w: 20,
      d: 10,
      tol: 0.05,
      source: "International Padel Federation",
      note: "20 x 10 m inside the walls",
    },
    defaults: { inset: 0, lit: true },
    drawn: true,
    tint: "#2c68a8",
    hitHeight: 4,
  }),
  tennis: k({
    key: "tennis",
    label: "Tennis court",
    group: "outdoor",
    standard: [36, 18],
    rule: {
      kind: "min",
      w: 34.75,
      d: 17.07,
      tol: 0.05,
      source: "ITF",
      note: "court 23.77 x 10.97 m; club play at least 5.48 m behind each baseline and 3.05 m at each side",
    },
    defaults: { lit: true },
    drawn: true,
    tint: "#b05e3e",
    hitHeight: 3.4,
  }),
  basketball: k({
    key: "basketball",
    label: "Basketball court",
    group: "outdoor",
    standard: [32, 19],
    rule: {
      kind: "min",
      w: 32,
      d: 19,
      tol: 0.05,
      source: "FIBA",
      note: "court 28 x 15 m with 2 m clear all round",
    },
    defaults: {
      inset: 2,
      circle: 1.8,
      key: [5.8, 4.9],
      hoop: 1.575,
      arc: 6.75,
      corner: 0.9,
      lit: true,
    },
    drawn: true,
    tint: "#c08a4a",
    hitHeight: 3.6,
  }),
  volleyball: k({
    key: "volleyball",
    label: "Volleyball court",
    group: "outdoor",
    standard: [24, 15],
    rule: {
      kind: "min",
      w: 24,
      d: 15,
      tol: 0.05,
      source: "FIVB",
      note: "court 18 x 9 m with a free zone of at least 3 m all round (5 m and 6.5 m in world competitions); net 2.43 m",
    },
    defaults: { lit: true },
    drawn: true,
    tint: "#c08a4a",
    hitHeight: 3,
  }),
  handball: k({
    key: "handball",
    label: "Handball court",
    group: "indoor",
    standard: [44, 24],
    rule: {
      kind: "min",
      w: 44,
      d: 22,
      tol: 0.05,
      source: "IHF",
      note: "court 40 x 20 m with a safety zone of at least 1 m along the sidelines and 2 m behind each goal line; goal 3 x 2 m",
    },
    defaults: {},
    drawn: true,
    tint: "#4b6fa8",
    hitHeight: 3,
  }),
  "pool-hall": k({
    key: "pool-hall",
    label: "Pool hall",
    group: "indoor",
    standard: [30, 18],
    rule: {
      kind: "exact",
      w: 25,
      d: 0,
      tol: 0.05,
      source: "World Aquatics",
      note: "short course pool 25 m; a competition lane is 2.5 m wide",
    },
    defaults: { pool: [2.5, 2.7, 25, 12.5], lanes: 6, flags: [5, 20], depth: 1.7 },
    drawn: true,
    tint: "#9fb8c4",
    hitHeight: 5,
  }),
  "mat-hall": k({
    key: "mat-hall",
    label: "Mat hall (martial arts)",
    group: "indoor",
    standard: [15, 12],
    rule: null,
    defaults: { mat: [1.5, 1.5, 12, 9] },
    drawn: true,
    tint: "#8b8fa3",
    hitHeight: 4,
  }),
  gymnastics: k({
    key: "gymnastics",
    label: "Gymnastics hall",
    group: "indoor",
    standard: [30, 20],
    rule: null,
    defaults: {},
    drawn: true,
    tint: "#8b8fa3",
    hitHeight: 4,
  }),
  track: k({
    key: "track",
    label: "Athletics track and straight",
    group: "outdoor",
    standard: [100, 10],
    rule: null,
    /** lanes: 0 = as many 1.22 m lanes as the width holds (8 at most). */
    defaults: { lanes: 0 },
    drawn: true,
    tint: "#a8513c",
    hitHeight: 2,
  }),
  "multi-use": k({
    key: "multi-use",
    label: "Multi-use hall",
    group: "indoor",
    standard: [34, 20],
    rule: null,
    defaults: {},
    drawn: true,
    tint: "#8b8fa3",
    hitHeight: 4,
  }),
  studio: k({
    key: "studio",
    label: "Studio or room",
    group: "indoor",
    standard: [12, 10],
    rule: null,
    defaults: { mats: false },
    drawn: true,
    tint: "#b69563",
    hitHeight: 3.5,
  }),
  fitness: k({
    key: "fitness",
    label: "Fitness room",
    group: "indoor",
    standard: [18, 14],
    rule: null,
    defaults: {},
    drawn: true,
    tint: "#7f8597",
    hitHeight: 3.5,
  }),
  reception: k({
    key: "reception",
    label: "Reception",
    group: "indoor",
    standard: [13, 10],
    rule: null,
    defaults: {},
    drawn: true,
    tint: "#a9ad9c",
    hitHeight: 3.5,
  }),
  changing: k({
    key: "changing",
    label: "Changing rooms",
    group: "indoor",
    standard: [12, 8],
    rule: null,
    defaults: {},
    drawn: true,
    tint: "#a9ad9c",
    hitHeight: 3.5,
  }),
  gallery: k({
    key: "gallery",
    label: "Viewing gallery",
    group: "indoor",
    standard: [20, 6],
    rule: null,
    /** openSide: 0 north, 1 south, 2 west, 3 east (the side open to the space below). */
    defaults: { openSide: 0 },
    drawn: true,
    tint: "#a9ad9c",
    hitHeight: 3.5,
  }),
  store: k({
    key: "store",
    label: "Store",
    group: "indoor",
    standard: [6, 4],
    rule: null,
    defaults: {},
    drawn: true,
    tint: "#9a968c",
    hitHeight: 3,
  }),
  pickup: k({
    key: "pickup",
    label: "Pickup zone",
    group: "zone",
    standard: [45, 9],
    rule: null,
    defaults: { bays: 8, bayFrom: 5, bayStep: 5, canopy: [16, 34] },
    drawn: true,
    tint: "#6f716b",
    hitHeight: 3.9,
  }),
  "car-park": k({
    key: "car-park",
    label: "Car park",
    group: "zone",
    standard: [30, 16],
    rule: null,
    defaults: {},
    drawn: true,
    tint: "#6f716b",
    hitHeight: 2,
  }),
  stand: k({
    key: "stand",
    label: "Stand",
    group: "outdoor",
    standard: [20, 5],
    rule: null,
    /** tiers: 0 = from the depth; facing: 0 north, 1 south, 2 west, 3 east (the side the pitch is on). */
    defaults: { tiers: 0, facing: 0 },
    drawn: true,
    tint: "#9a968c",
    hitHeight: 3,
  }),
  canopy: k({
    key: "canopy",
    label: "Shade canopy",
    group: "outdoor",
    standard: [10, 6],
    rule: null,
    defaults: {},
    drawn: true,
    tint: "#9a968c",
    hitHeight: 3.5,
  }),
  part: k({
    key: "part",
    label: "Part of a space (half pitch, lane)",
    group: "part",
    standard: [30, 40],
    rule: null,
    defaults: {},
    drawn: true,
    tint: "#3f7a46",
    hitHeight: 3,
  }),
};

/** The kind used for anything not in the library: a flat coloured slab with the space's name. */
export const SLAB: KindInfo = {
  key: "slab",
  label: "Other",
  group: "outdoor",
  standard: [10, 10],
  rule: null,
  defaults: {},
  drawn: true,
  tint: "#8a8d80",
  hitHeight: 2.5,
};

export const kindOf = (key: string): KindInfo => KINDS[key] ?? SLAB;

/** Settings a kind reads that have no default (the builders read them when present). */
const EXTRA_SPEC_KEYS: Record<string, string[]> = {
  reception: ["bands"],
};

/**
 * The spec keys a kind declares: its defaults plus the extras above. A kind not in the library has none.
 * Everything else is dropped from a space's `spec` when a model is parsed (D7: no free-form numbers).
 */
export function specKeysOf(kind: string): string[] {
  const info = KINDS[kind];
  if (!info) return [];
  return [...Object.keys(info.defaults), ...(EXTRA_SPEC_KEYS[kind] ?? [])];
}

/** The space's spec with the kind's defaults filled in. */
export function specOf(s: Pick<Space, "kind" | "spec">): Spec {
  return { ...kindOf(s.kind).defaults, ...s.spec };
}

export const num = (spec: Spec, key: string, fallback = 0): number => {
  const v = spec[key];
  return typeof v === "number" ? v : fallback;
};
export const nums = (spec: Spec, key: string, fallback: number[] = []): number[] => {
  const v = spec[key];
  return Array.isArray(v) ? v : fallback;
};
export const flag = (spec: Spec, key: string, fallback = false): boolean => {
  const v = spec[key];
  return typeof v === "boolean" ? v : fallback;
};
