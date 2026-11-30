/**
 * Realistic pitch paint (Coach Studio v2, plan §13). A pitch is content, not chrome: these are
 * fixed hex colours, the same in light and dark themes, so the Konva canvas, the PNG / PDF /
 * video exports and the screen always match (`exportPaint` returns this very object for either
 * theme). No CSS variables, no theme lookups — `scripts/__tests__/studio-v2.test.mjs` checks both.
 *
 * Plain data with no runtime import, so the node test runs it directly.
 */

export type Finish = "grass" | "wood" | "hard" | "sport";

export interface FinishPaint {
  /** The playing surface. */
  base: string;
  /** Alternate mowing stripe (grass) or board seams (wood); null = none. */
  stripe: string | null;
  /** Run-off outside the lines. */
  runoff: string;
  /** Painted lines. */
  line: string;
  /** Grain specks (opacity is in the colour). */
  grain: string;
}

export const FINISH_PAINT: Readonly<Record<Finish, FinishPaint>> = {
  grass: {
    base: "#2e7d47",
    stripe: "#28703f",
    runoff: "#24663a",
    line: "#f4f7f2",
    grain: "rgba(10,40,18,0.18)",
  },
  wood: {
    base: "#c98f58",
    stripe: "#c08651",
    runoff: "#a06d42",
    line: "#fdfaf5",
    grain: "rgba(90,50,20,0.14)",
  },
  hard: {
    base: "#3b6fa6",
    stripe: null,
    runoff: "#2f5b8a",
    line: "#ffffff",
    grain: "rgba(10,25,50,0.16)",
  },
  sport: {
    base: "#2f7f9a",
    stripe: null,
    runoff: "#d08a4e",
    line: "#ffffff",
    grain: "rgba(10,30,40,0.14)",
  },
};

/** Goals, nets, hoops, court nets and padel walls. */
export const FIXTURE_PAINT = {
  post: "#ffffff",
  postShadow: "rgba(0,0,0,0.35)",
  net: "rgba(255,255,255,0.55)",
  netBack: "rgba(0,0,0,0.18)",
  hoop: "#ff7a1a",
  backboard: "rgba(255,255,255,0.9)",
  courtNet: "rgba(250,250,250,0.85)",
  glass: "rgba(190,230,255,0.75)",
  mesh: "rgba(30,30,30,0.6)",
  zone: "rgba(255,255,255,0.08)",
  zoneLabel: "rgba(255,255,255,0.7)",
  netShadow: "#000000",
  /** The board-coloured chip behind each arrow swatch in the legend. */
  legendChip: "#1d2a20",
} as const;

/** Floodlight shading: four corner pools of light and a soft vignette (radial stops 0 → 1). */
export const FLOODLIGHT = {
  pool: ["rgba(255,255,240,0.10)", "rgba(255,255,240,0)"] as const,
  vignette: ["rgba(0,0,0,0)", "rgba(0,0,0,0.22)"] as const,
} as const;

/** Tokens with depth: a drop shadow under each and a top highlight. */
export const DEPTH = {
  shadow: "rgba(0,0,0,0.35)",
  shadowOffset: 0.18,
  highlight: "rgba(255,255,255,0.35)",
  nameText: "#ffffff",
  nameHalo: "rgba(0,0,0,0.55)",
} as const;

/** Real cone shapes: body, rim and shadow per equipment colour family. */
export const CONE_PAINT = {
  body: "#ff8a1f",
  rim: "#ffd2a6",
  shadow: "rgba(0,0,0,0.3)",
} as const;

/** Academorix AI on the board (ADR 0039): the lime cursor and its label, same in both themes. */
export const AI_CURSOR_PAINT = {
  fill: "#b5ff56",
  outline: "#151711",
  labelText: "#151711",
  drafting: "rgba(181,255,86,0.35)",
} as const;

/** Selection handles and the live metres readout. */
export const SELECTION_PAINT = {
  handle: "#ffffff",
  handleStroke: "#151711",
  box: "rgba(255,255,255,0.9)",
  readoutBg: "rgba(21,23,17,0.85)",
  readoutText: "#ffffff",
} as const;

export type Theme = "light" | "dark";

export interface RealisticPaint {
  finish: typeof FINISH_PAINT;
  fixture: typeof FIXTURE_PAINT;
  floodlight: typeof FLOODLIGHT;
  depth: typeof DEPTH;
  cone: typeof CONE_PAINT;
  ai: typeof AI_CURSOR_PAINT;
  selection: typeof SELECTION_PAINT;
}

const PAINT: RealisticPaint = Object.freeze({
  finish: FINISH_PAINT,
  fixture: FIXTURE_PAINT,
  floodlight: FLOODLIGHT,
  depth: DEPTH,
  cone: CONE_PAINT,
  ai: AI_CURSOR_PAINT,
  selection: SELECTION_PAINT,
});

/** What the screen paints with — the theme is accepted and ignored (content colours). */
export function screenPaint(_theme: Theme): RealisticPaint {
  return PAINT;
}

/** What an export paints with: the very same object, so a PNG matches the screen. */
export function exportPaint(_theme: Theme): RealisticPaint {
  return PAINT;
}

/** Every colour string in the paint (the test checks none is a CSS variable or theme token). */
export function paintColours(p: RealisticPaint = PAINT): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(p);
  return out.filter((s) => s.startsWith("#") || s.startsWith("rgb"));
}

/**
 * Deterministic grain specks for a field (board metres): the same board always gets the same
 * texture, on screen and in every export. `density` is specks per 100 m².
 */
export function grainSpecks(
  field: { x: number; y: number; w: number; h: number },
  density = 6,
  seed = 7,
): { x: number; y: number; r: number }[] {
  let s = seed >>> 0 || 1;
  const rnd = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10_000) / 10_000;
  };
  const n = Math.min(1500, Math.round(((field.w * field.h) / 100) * density));
  return Array.from({ length: n }, () => ({
    x: Math.round((field.x + rnd() * field.w) * 100) / 100,
    y: Math.round((field.y + rnd() * field.h) * 100) / 100,
    r: Math.round((0.05 + rnd() * 0.08) * 1000) / 1000,
  }));
}
