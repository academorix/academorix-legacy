import type { ArrowType, BoardToken } from "./schema";
import type { Ground } from "./surfaces";

/*
 * Board paint, one copy for the console editor and the native viewer (they each held a copy kept
 * in sync by hand). A pitch is content, not chrome: it keeps its colours in light and dark themes
 * (like a printed tactics board), and every colour here is a hex so the Konva canvas, the exported
 * PNG and the native canvas render identically. Brand volt marks our players. Pure data and
 * geometry: nothing here reads, stores or sends anything.
 */

export const GROUND_PAINT: Readonly<
  Record<Ground, { fill: string; stripe: string; line: string }>
> = {
  grass: { fill: "#2f7a4b", stripe: "#2b7045", line: "rgba(255,255,255,0.88)" },
  court: { fill: "#c48a55", stripe: "#bd8350", line: "rgba(255,255,255,0.92)" },
  hard: { fill: "#3a6ea5", stripe: "#36679b", line: "rgba(255,255,255,0.95)" },
  indoor: { fill: "#d29a5e", stripe: "#ca9358", line: "rgba(255,255,255,0.92)" },
};

/** Surround outside the field lines (run-off). */
export const RUNOFF: Readonly<Record<Ground, string>> = {
  grass: "#276a40",
  court: "#9e6c41",
  hard: "#2e5a88",
  indoor: "#a9763f",
};

export const TOKEN_PAINT: Readonly<
  Record<BoardToken["kind"], { fill: string; text: string; stroke: string }>
> = {
  player: { fill: "#c6f432", text: "#141612", stroke: "#141612" },
  opponent: { fill: "#e5484d", text: "#ffffff", stroke: "#4a0d10" },
  coach: { fill: "#f5b83d", text: "#141612", stroke: "#3d2a05" },
  ball: { fill: "#ffffff", text: "#141612", stroke: "#141612" },
};

export const ARROW_PAINT: Readonly<
  Record<ArrowType, { color: string; dash: number[] | null; width: number }>
> = {
  pass: { color: "#ffffff", dash: null, width: 0.25 },
  run: { color: "#fff27a", dash: [0.8, 0.6], width: 0.22 },
  dribble: { color: "#9fe8ff", dash: null, width: 0.2 },
  shot: { color: "#ff6b6b", dash: null, width: 0.35 },
};

export const ZONE_PAINT: Readonly<
  Record<"accent" | "danger" | "warning" | "info" | "neutral", string>
> = {
  accent: "#c6f432",
  danger: "#ff5a5f",
  warning: "#ffc53d",
  info: "#5ab0ff",
  neutral: "#ffffff",
};

export const EQUIPMENT_PAINT = {
  cone: "#ff8a1f",
  disc: "#ffd84d",
  pole: "#ffe14a",
  mannequin: "#4f7cff",
  goal: "#ffffff",
  mini_goal: "#ffffff",
  ladder: "#ffd84d",
  hurdle: "#ff5a5f",
  ball: "#ffffff",
} as const;

/** Status ring colours for real players (availability) — always paired with an icon/letter. */
export const STATUS_PAINT = {
  unavailable: "#ff4d4f",
  doubtful: "#ffb020",
  ineligible: "#ff4d4f",
  rsvpConfirmed: "#3ddc84",
  rsvpPending: "#c9c9c9",
} as const;

/** Token radius in metres, scaled a little with the surface so tokens read on small courts. */
export const tokenRadius = (surfaceWidth: number) =>
  Math.max(0.5, Math.min(2.2, surfaceWidth / 40));

/** The most zig-zag steps one segment gets, so a tiny wavelength or a huge length cannot run away. */
const MAX_WAVE_STEPS = 2000;

/**
 * A dribble is drawn as a zig-zag along the path. Returns flat points in metres. A wavelength or
 * amplitude that is not a finite positive number draws the path straight; a segment with a
 * non-finite end is skipped; no input makes it loop without end or return a NaN.
 */
export function wavyPoints(
  points: readonly number[],
  amplitude: number,
  wavelength: number,
): number[] {
  const out: number[] = [];
  const wavy = Number.isFinite(amplitude) && Number.isFinite(wavelength) && wavelength > 0;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const x0 = points[i]!;
    const y0 = points[i + 1]!;
    const x1 = points[i + 2]!;
    const y1 = points[i + 3]!;
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len === 0 || !Number.isFinite(len)) continue;
    const nx = -(y1 - y0) / len;
    const ny = (x1 - x0) / len;
    const steps = wavy
      ? Math.min(MAX_WAVE_STEPS, Math.max(2, Math.round(len / (wavelength / 2))))
      : 1;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      // Straight final stretch so the arrowhead sits cleanly.
      const off = !wavy || s === 0 || s >= steps - 1 ? 0 : (s % 2 === 0 ? 1 : -1) * amplitude;
      out.push(x0 + (x1 - x0) * t + nx * off, y0 + (y1 - y0) * t + ny * off);
    }
  }
  return out;
}

/**
 * Arrowhead triangle (base, tip, base) for a path ending at its last point. A path of fewer than two
 * points, or a non-finite coordinate or size, draws no head (an empty list, never a NaN).
 */
export function arrowHead(points: readonly number[], size: number): number[] {
  const n = points.length;
  if (n < 4 || !Number.isFinite(size)) return [];
  const last = points.slice(n - 4);
  if (!last.every((v) => Number.isFinite(v))) return [];
  const x1 = points[n - 2]!;
  const y1 = points[n - 1]!;
  const x0 = points[n - 4]!;
  const y0 = points[n - 3]!;
  const a = Math.atan2(y1 - y0, x1 - x0);
  return [
    x1 - size * Math.cos(a - 0.45),
    y1 - size * Math.sin(a - 0.45),
    x1,
    y1,
    x1 - size * Math.cos(a + 0.45),
    y1 - size * Math.sin(a + 0.45),
  ];
}

/** Event map marks (row 12.24): success is a filled dot, a miss a hollow ring — shape, not colour alone. */
export const EVENT_PAINT = {
  success: "#c6f432",
  fail: "#ffffff",
  outline: "#141612",
  marker: "#ffc53d",
  heat: "#ff8a1f",
} as const;

/*
 * Coach Studio v2 realistic pitch (`studio.layout.v2`): the content hexes the native viewer draws,
 * the same as the console's `pitch/realistic-paint.ts`. Drawn from the shared `pitchGeometry`.
 */
export const REALISTIC_FINISH: Readonly<
  Record<
    "grass" | "wood" | "hard" | "sport",
    { base: string; stripe: string | null; runoff: string; line: string }
  >
> = {
  grass: { base: "#2e7d47", stripe: "#28703f", runoff: "#24663a", line: "#f4f7f2" },
  wood: { base: "#c98f58", stripe: "#c08651", runoff: "#a06d42", line: "#fdfaf5" },
  hard: { base: "#3b6fa6", stripe: null, runoff: "#2f5b8a", line: "#ffffff" },
  sport: { base: "#2f7f9a", stripe: null, runoff: "#d08a4e", line: "#ffffff" },
};

export const REALISTIC_FIXTURE = {
  post: "#ffffff",
  net: "rgba(255,255,255,0.55)",
  netBack: "rgba(0,0,0,0.18)",
  hoop: "#ff7a1a",
  backboard: "rgba(255,255,255,0.9)",
  courtNet: "rgba(250,250,250,0.85)",
  glass: "rgba(190,230,255,0.75)",
  mesh: "rgba(30,30,30,0.6)",
} as const;

/** Academorix AI on the board (ADR 0039): lime cursor and label, same in both themes. */
export const AI_CURSOR_PAINT = {
  fill: "#b5ff56",
  outline: "#151711",
  labelText: "#151711",
  drafting: "rgba(181,255,86,0.35)",
} as const;
