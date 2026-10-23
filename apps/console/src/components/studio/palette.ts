import type { ArrowType, BoardToken, Ground } from "@academorix/domain";

/*
 * Board paint. A pitch is content, not chrome: it keeps its colours in light and dark
 * themes (like a printed tactics board), and every colour here is a hex so the Konva
 * canvas and the exported PNG render identically. Brand volt marks our players.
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

/** Event map marks (row 12.24): success is a filled dot, a miss a hollow ring — shape, not colour alone. */
export const EVENT_PAINT = {
  success: "#c6f432",
  fail: "#ffffff",
  outline: "#141612",
  marker: "#ffc53d",
  heat: "#ff8a1f",
} as const;

/** Token radius in metres, scaled a little with the surface so tokens read on small courts. */
export const tokenRadius = (surfaceWidth: number) =>
  Math.max(0.5, Math.min(2.2, surfaceWidth / 40));

/**
 * A dribble is drawn as a zig-zag along the path. Returns flat points in metres.
 */
export function wavyPoints(
  points: readonly number[],
  amplitude: number,
  wavelength: number,
): number[] {
  const out: number[] = [];
  for (let i = 0; i + 3 < points.length; i += 2) {
    const x0 = points[i]!;
    const y0 = points[i + 1]!;
    const x1 = points[i + 2]!;
    const y1 = points[i + 3]!;
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len === 0) continue;
    const nx = -(y1 - y0) / len;
    const ny = (x1 - x0) / len;
    const steps = Math.max(2, Math.round(len / (wavelength / 2)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      // Straight final stretch so the arrowhead sits cleanly.
      const off = s === 0 || s >= steps - 1 ? 0 : (s % 2 === 0 ? 1 : -1) * amplitude;
      out.push(x0 + (x1 - x0) * t + nx * off, y0 + (y1 - y0) * t + ny * off);
    }
  }
  return out;
}
