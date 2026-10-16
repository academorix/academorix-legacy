/**
 * The formation library, per format (a half pitch still plays 11-a-side). Slots are
 * normalised: `depth` 0 = own goal line / baseline → 1 = the far end of the formation's
 * area; `lateral` 0 = the top touchline on screen (a right-facing team's left) → 1 = bottom.
 * `placeFormation` projects them onto a surface in metres.
 */
import {
  intersectRect,
  surface as surfaceOf,
  type FormatKey,
  type Point,
  type Rect,
  type Surface,
} from "./surfaces";
import type { BoardFormation } from "./schema";

export interface FormationSlot {
  /** Stable within the formation: "gk", "lcb", … */
  id: string;
  /** Position code shown on the token ("CB", "PG", "OH"). */
  role: string;
  depth: number;
  lateral: number;
}

/**
 * Where the formation lives: across the whole visible field (football), or in the own
 * half around the basket / goal / net (basketball, handball, volleyball, tennis).
 */
export type FormationArea = "full" | "own_half";

export interface Formation {
  id: string;
  format: FormatKey;
  name: string;
  area: FormationArea;
  /** Defence, attack, a rotation… — for grouping in the picker. */
  phase: "shape" | "attack" | "defence" | "rotation";
  slots: readonly FormationSlot[];
}

type S = [id: string, role: string, depth: number, lateral: number];

const f = (
  id: string,
  format: FormatKey,
  name: string,
  slots: readonly S[],
  opts: { area?: FormationArea; phase?: Formation["phase"] } = {},
): Formation => ({
  id,
  format,
  name,
  area: opts.area ?? "full",
  phase: opts.phase ?? "shape",
  slots: slots.map(([sid, role, depth, lateral]) => ({ id: sid, role, depth, lateral })),
});

const GK: S = ["gk", "GK", 0.02, 0.5];
const BACK4: S[] = [
  ["lb", "LB", 0.22, 0.12],
  ["lcb", "CB", 0.19, 0.37],
  ["rcb", "CB", 0.19, 0.63],
  ["rb", "RB", 0.22, 0.88],
];

export const FORMATIONS: readonly Formation[] = [
  // --- football 11-a-side ---
  f("433", "football-11", "4-3-3", [
    GK,
    ...BACK4,
    ["lcm", "CM", 0.42, 0.3],
    ["cm", "CM", 0.38, 0.5],
    ["rcm", "CM", 0.42, 0.7],
    ["lw", "LW", 0.66, 0.14],
    ["st", "ST", 0.72, 0.5],
    ["rw", "RW", 0.66, 0.86],
  ]),
  f("442", "football-11", "4-4-2", [
    GK,
    ...BACK4,
    ["lm", "LM", 0.45, 0.12],
    ["lcm", "CM", 0.42, 0.38],
    ["rcm", "CM", 0.42, 0.62],
    ["rm", "RM", 0.45, 0.88],
    ["lst", "ST", 0.7, 0.4],
    ["rst", "ST", 0.7, 0.6],
  ]),
  f("352", "football-11", "3-5-2", [
    GK,
    ["lcb", "CB", 0.2, 0.28],
    ["cb", "CB", 0.18, 0.5],
    ["rcb", "CB", 0.2, 0.72],
    ["lwb", "LWB", 0.42, 0.08],
    ["lcm", "CM", 0.44, 0.33],
    ["cdm", "CDM", 0.36, 0.5],
    ["rcm", "CM", 0.44, 0.67],
    ["rwb", "RWB", 0.42, 0.92],
    ["lst", "ST", 0.7, 0.4],
    ["rst", "ST", 0.7, 0.6],
  ]),
  f("4231", "football-11", "4-2-3-1", [
    GK,
    ...BACK4,
    ["ldm", "CDM", 0.36, 0.38],
    ["rdm", "CDM", 0.36, 0.62],
    ["lam", "LAM", 0.56, 0.15],
    ["cam", "CAM", 0.56, 0.5],
    ["ram", "RAM", 0.56, 0.85],
    ["st", "ST", 0.74, 0.5],
  ]),
  f("4141", "football-11", "4-1-4-1", [
    GK,
    ...BACK4,
    ["cdm", "CDM", 0.34, 0.5],
    ["lm", "LM", 0.5, 0.12],
    ["lcm", "CM", 0.5, 0.38],
    ["rcm", "CM", 0.5, 0.62],
    ["rm", "RM", 0.5, 0.88],
    ["st", "ST", 0.72, 0.5],
  ]),
  f("532", "football-11", "5-3-2", [
    GK,
    ["lwb", "LWB", 0.28, 0.08],
    ["lcb", "CB", 0.2, 0.3],
    ["cb", "CB", 0.18, 0.5],
    ["rcb", "CB", 0.2, 0.7],
    ["rwb", "RWB", 0.28, 0.92],
    ["lcm", "CM", 0.44, 0.3],
    ["cm", "CM", 0.44, 0.5],
    ["rcm", "CM", 0.44, 0.7],
    ["lst", "ST", 0.7, 0.4],
    ["rst", "ST", 0.7, 0.6],
  ]),
  f("343", "football-11", "3-4-3", [
    GK,
    ["lcb", "CB", 0.2, 0.28],
    ["cb", "CB", 0.18, 0.5],
    ["rcb", "CB", 0.2, 0.72],
    ["lm", "LM", 0.44, 0.1],
    ["lcm", "CM", 0.42, 0.38],
    ["rcm", "CM", 0.42, 0.62],
    ["rm", "RM", 0.44, 0.9],
    ["lw", "LW", 0.68, 0.18],
    ["st", "ST", 0.72, 0.5],
    ["rw", "RW", 0.68, 0.82],
  ]),
  // --- football 9-a-side ---
  f("9-332", "football-9", "3-3-2", [
    GK,
    ["lb", "LB", 0.22, 0.2],
    ["cb", "CB", 0.2, 0.5],
    ["rb", "RB", 0.22, 0.8],
    ["lm", "LM", 0.45, 0.2],
    ["cm", "CM", 0.42, 0.5],
    ["rm", "RM", 0.45, 0.8],
    ["lst", "ST", 0.7, 0.38],
    ["rst", "ST", 0.7, 0.62],
  ]),
  f("9-323", "football-9", "3-2-3", [
    GK,
    ["lb", "LB", 0.22, 0.2],
    ["cb", "CB", 0.2, 0.5],
    ["rb", "RB", 0.22, 0.8],
    ["lcm", "CM", 0.42, 0.38],
    ["rcm", "CM", 0.42, 0.62],
    ["lw", "LW", 0.66, 0.15],
    ["st", "ST", 0.72, 0.5],
    ["rw", "RW", 0.66, 0.85],
  ]),
  f("9-2321", "football-9", "2-3-2-1", [
    GK,
    ["lcb", "CB", 0.2, 0.35],
    ["rcb", "CB", 0.2, 0.65],
    ["lm", "LM", 0.4, 0.15],
    ["cm", "CM", 0.38, 0.5],
    ["rm", "RM", 0.4, 0.85],
    ["lam", "AM", 0.58, 0.35],
    ["ram", "AM", 0.58, 0.65],
    ["st", "ST", 0.74, 0.5],
  ]),
  // --- football 7-a-side ---
  f("7-231", "football-7", "2-3-1", [
    GK,
    ["lcb", "CB", 0.22, 0.32],
    ["rcb", "CB", 0.22, 0.68],
    ["lm", "LM", 0.45, 0.15],
    ["cm", "CM", 0.42, 0.5],
    ["rm", "RM", 0.45, 0.85],
    ["st", "ST", 0.7, 0.5],
  ]),
  f("7-321", "football-7", "3-2-1", [
    GK,
    ["lb", "LB", 0.22, 0.2],
    ["cb", "CB", 0.2, 0.5],
    ["rb", "RB", 0.22, 0.8],
    ["lcm", "CM", 0.45, 0.35],
    ["rcm", "CM", 0.45, 0.65],
    ["st", "ST", 0.7, 0.5],
  ]),
  f("7-2121", "football-7", "2-1-2-1", [
    GK,
    ["lcb", "CB", 0.22, 0.32],
    ["rcb", "CB", 0.22, 0.68],
    ["cdm", "CDM", 0.36, 0.5],
    ["lm", "LM", 0.52, 0.2],
    ["rm", "RM", 0.52, 0.8],
    ["st", "ST", 0.72, 0.5],
  ]),
  // --- football 5-a-side ---
  f("5-121", "football-5", "1-2-1 diamond", [
    GK,
    ["def", "DEF", 0.25, 0.5],
    ["lw", "LW", 0.45, 0.2],
    ["rw", "RW", 0.45, 0.8],
    ["piv", "ST", 0.68, 0.5],
  ]),
  f("5-22", "football-5", "2-2 box", [
    GK,
    ["ld", "DEF", 0.25, 0.3],
    ["rd", "DEF", 0.25, 0.7],
    ["lf", "FWD", 0.6, 0.3],
    ["rf", "FWD", 0.6, 0.7],
  ]),
  // --- futsal ---
  f("fut-121", "futsal", "1-2-1 diamond", [
    GK,
    ["fixo", "FIXO", 0.28, 0.5],
    ["lala", "ALA", 0.48, 0.18],
    ["rala", "ALA", 0.48, 0.82],
    ["pivo", "PIVO", 0.72, 0.5],
  ]),
  f("fut-22", "futsal", "2-2 box", [
    GK,
    ["ld", "DEF", 0.28, 0.3],
    ["rd", "DEF", 0.28, 0.7],
    ["lf", "ALA", 0.6, 0.3],
    ["rf", "ALA", 0.6, 0.7],
  ]),
  f("fut-31", "futsal", "3-1", [
    GK,
    ["lala", "ALA", 0.35, 0.15],
    ["fixo", "FIXO", 0.3, 0.5],
    ["rala", "ALA", 0.35, 0.85],
    ["pivo", "PIVO", 0.7, 0.5],
  ]),
  f("fut-40", "futsal", "4-0 rotation", [
    GK,
    ["l1", "ALA", 0.45, 0.1],
    ["l2", "FIXO", 0.4, 0.37],
    ["l3", "FIXO", 0.4, 0.63],
    ["l4", "ALA", 0.45, 0.9],
  ]),
  // --- basketball (own half: 0 = baseline → 1 = half-court line) ---
  f(
    "bb-131",
    "basketball",
    "1-3-1 zone",
    [
      ["pg", "PG", 0.62, 0.5],
      ["lw", "SG", 0.4, 0.12],
      ["hp", "C", 0.32, 0.5],
      ["rw", "SF", 0.4, 0.88],
      ["bl", "PF", 0.08, 0.5],
    ],
    { area: "own_half", phase: "defence" },
  ),
  f(
    "bb-23",
    "basketball",
    "2-3 zone",
    [
      ["lg", "PG", 0.45, 0.35],
      ["rg", "SG", 0.45, 0.65],
      ["lf", "SF", 0.18, 0.15],
      ["c", "C", 0.12, 0.5],
      ["rf", "PF", 0.18, 0.85],
    ],
    { area: "own_half", phase: "defence" },
  ),
  f(
    "bb-32",
    "basketball",
    "3-2 zone",
    [
      ["lw", "SG", 0.45, 0.2],
      ["top", "PG", 0.52, 0.5],
      ["rw", "SF", 0.45, 0.8],
      ["lb", "PF", 0.2, 0.3],
      ["rb", "C", 0.2, 0.7],
    ],
    { area: "own_half", phase: "defence" },
  ),
  f(
    "bb-5out",
    "basketball",
    "5-out",
    [
      ["pg", "PG", 0.62, 0.5],
      ["lw", "SG", 0.46, 0.12],
      ["rw", "SF", 0.46, 0.88],
      ["lc", "PF", 0.05, 0.06],
      ["rc", "C", 0.05, 0.94],
    ],
    { area: "own_half", phase: "attack" },
  ),
  f(
    "bb-4out",
    "basketball",
    "4-out 1-in",
    [
      ["pg", "PG", 0.62, 0.5],
      ["lw", "SG", 0.46, 0.14],
      ["rw", "SF", 0.46, 0.86],
      ["lc", "PF", 0.05, 0.06],
      ["post", "C", 0.16, 0.62],
    ],
    { area: "own_half", phase: "attack" },
  ),
  f(
    "bb-horns",
    "basketball",
    "Horns",
    [
      ["pg", "PG", 0.64, 0.5],
      ["le", "PF", 0.4, 0.34],
      ["re", "C", 0.4, 0.66],
      ["lc", "SG", 0.05, 0.06],
      ["rc", "SF", 0.05, 0.94],
    ],
    { area: "own_half", phase: "attack" },
  ),
  // --- handball (own half: 0 = goal line → 1 = centre line) ---
  f(
    "hb-60",
    "handball",
    "6-0 defence",
    [
      ["gk", "GK", 0.03, 0.5],
      ["lw", "LW", 0.18, 0.08],
      ["lb", "LB", 0.3, 0.26],
      ["lc", "CB", 0.34, 0.43],
      ["rc", "CB", 0.34, 0.57],
      ["rb", "RB", 0.3, 0.74],
      ["rw", "RW", 0.18, 0.92],
    ],
    { area: "own_half", phase: "defence" },
  ),
  f(
    "hb-51",
    "handball",
    "5-1 defence",
    [
      ["gk", "GK", 0.03, 0.5],
      ["lw", "LW", 0.18, 0.1],
      ["lb", "LB", 0.3, 0.3],
      ["c", "CB", 0.34, 0.5],
      ["rb", "RB", 0.3, 0.7],
      ["rw", "RW", 0.18, 0.9],
      ["top", "FWD", 0.5, 0.5],
    ],
    { area: "own_half", phase: "defence" },
  ),
  f(
    "hb-321",
    "handball",
    "3-2-1 defence",
    [
      ["gk", "GK", 0.03, 0.5],
      ["l", "LB", 0.3, 0.2],
      ["c", "CB", 0.32, 0.5],
      ["r", "RB", 0.3, 0.8],
      ["lh", "LH", 0.44, 0.32],
      ["rh", "RH", 0.44, 0.68],
      ["top", "FWD", 0.56, 0.5],
    ],
    { area: "own_half", phase: "defence" },
  ),
  // --- volleyball (own half: 0 = end line → 1 = net; right = bottom when facing the net) ---
  f(
    "vb-base",
    "volleyball",
    "Base rotation",
    [
      ["p1", "S", 0.2, 0.85],
      ["p6", "MB", 0.2, 0.5],
      ["p5", "OH", 0.2, 0.15],
      ["p4", "OH", 0.78, 0.15],
      ["p3", "MB", 0.78, 0.5],
      ["p2", "OPP", 0.78, 0.85],
    ],
    { area: "own_half", phase: "rotation" },
  ),
  f(
    "vb-51w",
    "volleyball",
    "5-1 serve receive (W)",
    [
      ["p1", "S", 0.55, 0.9],
      ["p6", "L", 0.3, 0.5],
      ["p5", "OH", 0.35, 0.18],
      ["p4", "OH", 0.55, 0.3],
      ["p3", "MB", 0.85, 0.5],
      ["p2", "OPP", 0.4, 0.8],
    ],
    { area: "own_half", phase: "rotation" },
  ),
  f(
    "vb-62",
    "volleyball",
    "6-2",
    [
      ["p1", "S", 0.2, 0.85],
      ["p6", "MB", 0.2, 0.5],
      ["p5", "OH", 0.2, 0.15],
      ["p4", "S", 0.78, 0.15],
      ["p3", "MB", 0.78, 0.5],
      ["p2", "OH", 0.78, 0.85],
    ],
    { area: "own_half", phase: "rotation" },
  ),
  // --- tennis doubles (own half: 0 = baseline → 1 = net) ---
  f(
    "tn-upback",
    "tennis-doubles",
    "Up and back",
    [
      ["srv", "SRV", 0.02, 0.72],
      ["net", "NET", 0.72, 0.3],
    ],
    { area: "own_half" },
  ),
  f(
    "tn-bothback",
    "tennis-doubles",
    "Both back",
    [
      ["l", "L", 0.02, 0.3],
      ["r", "R", 0.02, 0.7],
    ],
    { area: "own_half" },
  ),
  f(
    "tn-i",
    "tennis-doubles",
    "I-formation",
    [
      ["srv", "SRV", 0.02, 0.5],
      ["net", "NET", 0.72, 0.5],
    ],
    { area: "own_half" },
  ),
];

export const formation = (id: string | null | undefined): Formation | null =>
  (id && FORMATIONS.find((x) => x.id === id)) || null;

export const formationsFor = (format: FormatKey): readonly Formation[] =>
  FORMATIONS.filter((x) => x.format === format);

export interface PlacedSlot extends FormationSlot, Point {}

/** The rect a formation's normalised slots map into on a surface. */
export function formationArea(s: Surface, area: FormationArea): Rect {
  const visible = intersectRect(s.field, s.viewBox);
  if (area === "full") return visible;
  return intersectRect(visible, { x: s.field.x, y: s.field.y, w: s.field.w / 2, h: s.field.h });
}

/**
 * Projects a formation onto a surface in metres. `away` mirrors it across the field's
 * centre line (attacking right → left). Slots keep a small inset from the lines.
 */
export function placeFormation(
  fm: Formation,
  surfaceId: string,
  side: "home" | "away" = "home",
): PlacedSlot[] {
  const s = surfaceOf(surfaceId);
  const a = formationArea(s, fm.area);
  const insetX = a.w * 0.03;
  const insetY = a.h * 0.05;
  const cx = s.field.x + s.field.w / 2;
  return fm.slots.map((slot) => {
    let x = a.x + insetX + slot.depth * (a.w - 2 * insetX);
    const y = a.y + insetY + slot.lateral * (a.h - 2 * insetY);
    if (side === "away") x = 2 * cx - x;
    return { ...slot, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  });
}

// --- the board's formation object (X.79) -------------------------------------------------------

/** The snapshot a board keeps of a formation (`BoardContent.formation`). */
export function boardFormationOf(fm: Formation): BoardFormation {
  return {
    templateId: fm.id || null,
    name: fm.name.slice(0, 40),
    format: fm.format,
    area: fm.area,
    slots: fm.slots.map((s) => ({ id: s.id, role: s.role, depth: s.depth, lateral: s.lateral })),
  };
}

/** A board's formation object as a `Formation` (for `placeFormation` and the pickers). */
export function asFormation(bf: BoardFormation): Formation {
  return {
    id: bf.templateId ?? "",
    format: bf.format,
    name: bf.name,
    area: bf.area,
    phase: "shape",
    slots: bf.slots,
  };
}

const clamp01 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;

/**
 * The normalised slot of a point on a surface — the inverse of `placeFormation` (home side), so
 * capturing a shape and laying it again puts every player back where they stood.
 */
export function normaliseOnSurface(
  surfaceId: string,
  area: FormationArea,
  p: Point,
): { depth: number; lateral: number } {
  const s = surfaceOf(surfaceId);
  const a = formationArea(s, area);
  const insetX = a.w * 0.03;
  const insetY = a.h * 0.05;
  return {
    depth: clamp01((p.x - a.x - insetX) / Math.max(1e-6, a.w - 2 * insetX)),
    lateral: clamp01((p.y - a.y - insetY) / Math.max(1e-6, a.h - 2 * insetY)),
  };
}

/** Normalised slots, validated for a saved template: 1–15 slots, unique ids, roles set. */
export function validateFormationSlots(
  slots: readonly FormationSlot[],
): { ok: true; slots: FormationSlot[] } | { ok: false; error: string } {
  if (slots.length < 1 || slots.length > 15)
    return { ok: false, error: "A formation has 1 to 15 positions" };
  const ids = new Set<string>();
  const out: FormationSlot[] = [];
  for (const s of slots) {
    const id = String(s.id ?? "").trim();
    const role = String(s.role ?? "").trim();
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(id)) return { ok: false, error: "A position id is invalid" };
    if (ids.has(id)) return { ok: false, error: "Two positions share an id" };
    if (role.length < 1 || role.length > 12)
      return { ok: false, error: "Give every position a short code (1–12 characters)" };
    if (
      typeof s.depth !== "number" ||
      typeof s.lateral !== "number" ||
      !Number.isFinite(s.depth) ||
      !Number.isFinite(s.lateral) ||
      s.depth < 0 ||
      s.depth > 1 ||
      s.lateral < 0 ||
      s.lateral > 1
    )
      return { ok: false, error: "A position is off the field" };
    ids.add(id);
    out.push({ id, role, depth: s.depth, lateral: s.lateral });
  }
  return { ok: true, slots: out };
}
