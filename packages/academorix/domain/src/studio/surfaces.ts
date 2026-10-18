/**
 * Coach Studio surfaces — the pitch, court or field a board is drawn on.
 *
 * A surface is pure geometry in metres: the playing area (`field`), the window a board
 * shows (`viewBox` — a half or third pitch is the full pitch's markings seen through a
 * smaller window, so tokens keep one coordinate system), and its line markings as
 * primitives. Renderers (Konva on web, react-native-svg on mobile) draw every marking
 * through `markingPath()`, so a surface is added here once and appears everywhere.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Line markings. Angles are degrees, 0 = +x, clockwise (screen coordinates, y down). */
export type Marking =
  | { kind: "rect"; x: number; y: number; w: number; h: number; fill?: boolean; dashed?: boolean }
  | { kind: "line"; points: readonly number[]; dashed?: boolean }
  | { kind: "circle"; x: number; y: number; r: number; fill?: boolean; dashed?: boolean }
  | { kind: "arc"; x: number; y: number; r: number; start: number; end: number; dashed?: boolean };

export const SURFACE_IDS = [
  "football-11",
  "football-11-half",
  "football-11-third",
  "football-9",
  "football-7",
  "football-5",
  "futsal",
  "basketball-full",
  "basketball-half",
  "tennis",
  "handball",
  "volleyball",
  "padel",
  "generic-field",
] as const;

export type SurfaceId = (typeof SURFACE_IDS)[number];

/** Which formation library a surface uses (a half pitch still plays 11-a-side). */
export type FormatKey =
  | "football-11"
  | "football-9"
  | "football-7"
  | "football-5"
  | "futsal"
  | "basketball"
  | "tennis-doubles"
  | "handball"
  | "volleyball"
  | "generic";

export type Ground = "grass" | "court" | "hard" | "indoor";

export interface Surface {
  id: SurfaceId;
  label: string;
  format: FormatKey;
  ground: Ground;
  /** The playing area. */
  field: Rect;
  /** What the board shows (margins included). */
  viewBox: Rect;
  markings: readonly Marking[];
  /** Players per side on this surface (null = free). */
  playersPerSide: number | null;
}

// --- geometry helpers ------------------------------------------------------------------

const rad = (deg: number) => (deg * Math.PI) / 180;
const round = (n: number) => Math.round(n * 1000) / 1000;

function mirrorMarking(m: Marking, width: number): Marking {
  switch (m.kind) {
    case "rect":
      return { ...m, x: width - m.x - m.w };
    case "line":
      return { ...m, points: m.points.map((v, i) => (i % 2 === 0 ? width - v : v)) };
    case "circle":
      return { ...m, x: width - m.x };
    case "arc":
      return { ...m, x: width - m.x, start: 180 - m.end, end: 180 - m.start };
  }
}

/** Both ends of a symmetric pitch/court from one end's markings. */
const bothEnds = (end: readonly Marking[], width: number): Marking[] => [
  ...end,
  ...end.map((m) => mirrorMarking(m, width)),
];

/** An SVG path `d` for one marking — used verbatim by Konva `<Path>` and RN-SVG `<Path>`. */
export function markingPath(m: Marking): string {
  switch (m.kind) {
    case "rect":
      return `M${round(m.x)} ${round(m.y)}h${round(m.w)}v${round(m.h)}h${round(-m.w)}Z`;
    case "line": {
      const p = m.points.map(round);
      let d = `M${p[0]} ${p[1]}`;
      for (let i = 2; i + 1 < p.length; i += 2) d += `L${p[i]} ${p[i + 1]}`;
      return d;
    }
    case "circle":
      return `M${round(m.x - m.r)} ${round(m.y)}a${round(m.r)} ${round(m.r)} 0 1 0 ${round(2 * m.r)} 0a${round(m.r)} ${round(m.r)} 0 1 0 ${round(-2 * m.r)} 0Z`;
    case "arc": {
      let sweep = m.end - m.start;
      while (sweep <= 0) sweep += 360;
      const sx = m.x + m.r * Math.cos(rad(m.start));
      const sy = m.y + m.r * Math.sin(rad(m.start));
      const ex = m.x + m.r * Math.cos(rad(m.start + sweep));
      const ey = m.y + m.r * Math.sin(rad(m.start + sweep));
      return `M${round(sx)} ${round(sy)}A${round(m.r)} ${round(m.r)} 0 ${sweep > 180 ? 1 : 0} 1 ${round(ex)} ${round(ey)}`;
    }
  }
}

// --- surfaces --------------------------------------------------------------------------

interface PitchSpec {
  w: number;
  h: number;
  box: [depth: number, width: number];
  six: [depth: number, width: number] | null;
  spot: number;
  circle: number;
  goal: number;
}

function footballMarkings(s: PitchSpec): Marking[] {
  const cy = s.h / 2;
  const end: Marking[] = [
    { kind: "rect", x: 0, y: cy - s.box[1] / 2, w: s.box[0], h: s.box[1] },
    { kind: "circle", x: s.spot, y: cy, r: 0.25, fill: true },
    { kind: "rect", x: -1.2, y: cy - s.goal / 2, w: 1.2, h: s.goal },
  ];
  if (s.six) end.push({ kind: "rect", x: 0, y: cy - s.six[1] / 2, w: s.six[0], h: s.six[1] });
  const gap = s.box[0] - s.spot;
  if (gap < s.circle) {
    const a = (Math.acos(gap / s.circle) * 180) / Math.PI;
    end.push({ kind: "arc", x: s.spot, y: cy, r: s.circle, start: -a, end: a });
  }
  return [
    { kind: "rect", x: 0, y: 0, w: s.w, h: s.h },
    { kind: "line", points: [s.w / 2, 0, s.w / 2, s.h] },
    { kind: "circle", x: s.w / 2, y: cy, r: s.circle },
    { kind: "circle", x: s.w / 2, y: cy, r: 0.25, fill: true },
    ...bothEnds(end, s.w),
  ];
}

/** A D-shaped area (futsal / handball): quarter circles from each post joined by a line. */
function dArea(cy: number, halfGoal: number, r: number, dashed = false): Marking[] {
  return [
    { kind: "arc", x: 0, y: cy - halfGoal, r, start: -90, end: 0, dashed },
    { kind: "line", points: [r, cy - halfGoal, r, cy + halfGoal], dashed },
    { kind: "arc", x: 0, y: cy + halfGoal, r, start: 0, end: 90, dashed },
  ];
}

const margin = (field: Rect, m: number): Rect => ({
  x: field.x - m,
  y: field.y - m,
  w: field.w + 2 * m,
  h: field.h + 2 * m,
});

function football(
  id: SurfaceId,
  label: string,
  format: FormatKey,
  players: number,
  spec: PitchSpec,
  view?: (field: Rect) => Rect,
): Surface {
  const field = { x: 0, y: 0, w: spec.w, h: spec.h };
  return {
    id,
    label,
    format,
    ground: "grass",
    field,
    viewBox: view ? view(field) : margin(field, 2),
    markings: footballMarkings(spec),
    playersPerSide: players,
  };
}

const PITCH_11: PitchSpec = {
  w: 105,
  h: 68,
  box: [16.5, 40.32],
  six: [5.5, 18.32],
  spot: 11,
  circle: 9.15,
  goal: 7.32,
};

const futsalField: Rect = { x: 0, y: 0, w: 40, h: 20 };
const handballField: Rect = { x: 0, y: 0, w: 40, h: 20 };
const basketballField: Rect = { x: 0, y: 0, w: 28, h: 15 };
const tennisField: Rect = { x: 0, y: 0, w: 23.77, h: 10.97 };
const volleyballField: Rect = { x: 0, y: 0, w: 18, h: 9 };

function basketballEnd(): Marking[] {
  const cy = 7.5;
  const hoop = 1.575;
  // Three-point line: straight 0.9 m from each sideline until it meets the 6.75 m arc.
  const straight = hoop + Math.sqrt(6.75 ** 2 - (cy - 0.9) ** 2);
  const a = (Math.atan2(cy - 0.9, straight - hoop) * 180) / Math.PI;
  return [
    { kind: "rect", x: 0, y: cy - 2.45, w: 5.8, h: 4.9 },
    { kind: "circle", x: 5.8, y: cy, r: 1.8 },
    { kind: "circle", x: hoop, y: cy, r: 0.225 },
    { kind: "line", points: [1.2, cy - 0.9, 1.2, cy + 0.9] },
    { kind: "line", points: [0, 0.9, straight, 0.9] },
    { kind: "line", points: [0, 14.1, straight, 14.1] },
    { kind: "arc", x: hoop, y: cy, r: 6.75, start: -a, end: a },
    { kind: "arc", x: hoop, y: cy, r: 1.25, start: -90, end: 90 },
  ];
}

function handballEnd(): Marking[] {
  return [
    ...dArea(10, 1.5, 6),
    ...dArea(10, 1.5, 9, true),
    { kind: "line", points: [7, 9.5, 7, 10.5] },
    { kind: "line", points: [4, 9.925, 4, 10.075] },
    { kind: "rect", x: -1, y: 8.5, w: 1, h: 3 },
  ];
}

function futsalEnd(): Marking[] {
  return [
    ...dArea(10, 1.5, 6),
    { kind: "circle", x: 6, y: 10, r: 0.15, fill: true },
    { kind: "circle", x: 10, y: 10, r: 0.15, fill: true },
    { kind: "rect", x: -1, y: 8.5, w: 1, h: 3 },
  ];
}

export const SURFACES: Readonly<Record<SurfaceId, Surface>> = {
  "football-11": football("football-11", "Full pitch · 11-a-side", "football-11", 11, PITCH_11),
  "football-11-half": football(
    "football-11-half",
    "Half pitch",
    "football-11",
    11,
    PITCH_11,
    (f) => ({
      x: f.w / 2 - 1,
      y: f.y - 2,
      w: f.w / 2 + 3,
      h: f.h + 4,
    }),
  ),
  "football-11-third": football(
    "football-11-third",
    "Final third",
    "football-11",
    11,
    PITCH_11,
    (f) => ({
      x: (f.w * 2) / 3 - 1,
      y: f.y - 2,
      w: f.w / 3 + 3,
      h: f.h + 4,
    }),
  ),
  "football-9": football("football-9", "9-a-side pitch", "football-9", 9, {
    w: 73,
    h: 46,
    box: [13, 32],
    six: [4, 14],
    spot: 9,
    circle: 7,
    goal: 4.88,
  }),
  "football-7": football("football-7", "7-a-side pitch", "football-7", 7, {
    w: 55,
    h: 37,
    box: [9, 16],
    six: null,
    spot: 8,
    circle: 5.5,
    goal: 3.66,
  }),
  "football-5": football("football-5", "5-a-side pitch", "football-5", 5, {
    w: 37,
    h: 27,
    box: [6, 14],
    six: null,
    spot: 6,
    circle: 4,
    goal: 3.66,
  }),
  futsal: {
    id: "futsal",
    label: "Futsal court",
    format: "futsal",
    ground: "indoor",
    field: futsalField,
    viewBox: margin(futsalField, 1.5),
    markings: [
      { kind: "rect", x: 0, y: 0, w: 40, h: 20 },
      { kind: "line", points: [20, 0, 20, 20] },
      { kind: "circle", x: 20, y: 10, r: 3 },
      ...bothEnds(futsalEnd(), 40),
    ],
    playersPerSide: 5,
  },
  "basketball-full": {
    id: "basketball-full",
    label: "Full court",
    format: "basketball",
    ground: "court",
    field: basketballField,
    viewBox: margin(basketballField, 1),
    markings: [
      { kind: "rect", x: 0, y: 0, w: 28, h: 15 },
      { kind: "line", points: [14, 0, 14, 15] },
      { kind: "circle", x: 14, y: 7.5, r: 1.8 },
      ...bothEnds(basketballEnd(), 28),
    ],
    playersPerSide: 5,
  },
  "basketball-half": {
    id: "basketball-half",
    label: "Half court",
    format: "basketball",
    ground: "court",
    field: basketballField,
    viewBox: { x: -1, y: -1, w: 16, h: 17 },
    markings: [
      { kind: "rect", x: 0, y: 0, w: 28, h: 15 },
      { kind: "line", points: [14, 0, 14, 15] },
      { kind: "circle", x: 14, y: 7.5, r: 1.8 },
      ...basketballEnd(),
    ],
    playersPerSide: 5,
  },
  tennis: {
    id: "tennis",
    label: "Tennis court",
    format: "tennis-doubles",
    ground: "hard",
    field: tennisField,
    viewBox: { x: -4, y: -2.5, w: 31.77, h: 15.97 },
    markings: [
      { kind: "rect", x: 0, y: 0, w: 23.77, h: 10.97 },
      { kind: "line", points: [0, 1.37, 23.77, 1.37] },
      { kind: "line", points: [0, 9.6, 23.77, 9.6] },
      { kind: "line", points: [11.885, -0.9, 11.885, 11.87] },
      { kind: "line", points: [5.485, 1.37, 5.485, 9.6] },
      { kind: "line", points: [18.285, 1.37, 18.285, 9.6] },
      { kind: "line", points: [5.485, 5.485, 18.285, 5.485] },
      { kind: "line", points: [0, 5.485, 0.2, 5.485] },
      { kind: "line", points: [23.57, 5.485, 23.77, 5.485] },
    ],
    playersPerSide: 2,
  },
  handball: {
    id: "handball",
    label: "Handball court",
    format: "handball",
    ground: "indoor",
    field: handballField,
    viewBox: margin(handballField, 1.5),
    markings: [
      { kind: "rect", x: 0, y: 0, w: 40, h: 20 },
      { kind: "line", points: [20, 0, 20, 20] },
      ...bothEnds(handballEnd(), 40),
    ],
    playersPerSide: 7,
  },
  volleyball: {
    id: "volleyball",
    label: "Volleyball court",
    format: "volleyball",
    ground: "indoor",
    field: volleyballField,
    viewBox: margin(volleyballField, 2.5),
    markings: [
      { kind: "rect", x: 0, y: 0, w: 18, h: 9 },
      { kind: "line", points: [9, -0.5, 9, 9.5] },
      { kind: "line", points: [6, 0, 6, 9] },
      { kind: "line", points: [12, 0, 12, 9] },
    ],
    playersPerSide: 6,
  },
  // 20 × 10 m; service lines 6.95 m from the net, centre service line between them.
  padel: {
    id: "padel",
    label: "Padel court",
    format: "tennis-doubles",
    ground: "hard",
    field: { x: 0, y: 0, w: 20, h: 10 },
    viewBox: { x: -1.5, y: -1.5, w: 23, h: 13 },
    markings: [
      { kind: "rect", x: 0, y: 0, w: 20, h: 10 },
      { kind: "line", points: [10, -0.5, 10, 10.5] },
      { kind: "line", points: [3.05, 0, 3.05, 10] },
      { kind: "line", points: [16.95, 0, 16.95, 10] },
      { kind: "line", points: [3.05, 5, 16.95, 5] },
    ],
    playersPerSide: 2,
  },
  "generic-field": {
    id: "generic-field",
    label: "Open field",
    format: "generic",
    ground: "grass",
    field: { x: 0, y: 0, w: 60, h: 40 },
    viewBox: { x: -2, y: -2, w: 64, h: 44 },
    markings: [{ kind: "rect", x: 0, y: 0, w: 60, h: 40 }],
    playersPerSide: null,
  },
};

export function surface(id: string | null | undefined): Surface {
  return id && id in SURFACES ? SURFACES[id as SurfaceId] : SURFACES["generic-field"];
}

export const isSurfaceId = (v: unknown): v is SurfaceId =>
  typeof v === "string" && (SURFACE_IDS as readonly string[]).includes(v);

/** The intersection of two rects (empty rects collapse to zero size). */
export function intersectRect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  return { x, y, w: Math.max(0, r - x), h: Math.max(0, bottom - y) };
}
