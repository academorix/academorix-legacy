/*
 * The numbers and rules of the Website editor's docked panels (owner rule of 16 Nov 2026, W5),
 * with no React and no imports so a test can run them. `editor-panels.tsx` draws them.
 */

export type PanelSide = "start" | "end";

/** Default, smallest and largest width of each panel, in px (the rule's numbers). */
export const PANEL_WIDTH = {
  start: { def: 320, min: 280, max: 420 },
  end: { def: 360, min: 320, max: 480 },
} as const;

/** The canvas is never narrower than this while the panels are docked. */
export const CANVAS_MIN = 640;

/** Opening and closing a panel takes this long (the canvas resizes with it). */
export const PANEL_MS = 200;

/** Below this viewport width the panels are bottom sheets instead of docked columns. */
export const DOCK_MIN_VIEWPORT = 1000;

export function clampWidth(side: PanelSide, width: number): number {
  const { min, max } = PANEL_WIDTH[side];
  return Math.min(max, Math.max(min, Math.round(width)));
}

/** True when both panels, at these widths, leave the canvas its minimum. */
export function bothFit(row: number, start: number, end: number): boolean {
  return row - start - end >= CANVAS_MIN;
}

/**
 * Which panels show now. `startOpen` / `endOpen` are the person's choices; `last` is the one they
 * opened most recently. When both are chosen but do not fit, the one opened earlier gives way
 * (it comes back by itself when there is room again, and the person's choice is not rewritten).
 */
export function shownPanels(input: {
  row: number;
  startOpen: boolean;
  endOpen: boolean;
  startWidth: number;
  endWidth: number;
  last: PanelSide;
}): { start: boolean; end: boolean } {
  const { row, startOpen, endOpen, startWidth, endWidth, last } = input;
  // Before the row is measured (first paint) trust the choices.
  if (!row || !startOpen || !endOpen || bothFit(row, startWidth, endWidth))
    return { start: startOpen, end: endOpen };
  return last === "start" ? { start: true, end: false } : { start: false, end: true };
}

/** The widest a panel may be made while the canvas keeps its minimum. */
export function maxFor(side: PanelSide, row: number, otherShown: number): number {
  const room = row ? row - CANVAS_MIN - otherShown : PANEL_WIDTH[side].max;
  return Math.max(PANEL_WIDTH[side].min, Math.min(PANEL_WIDTH[side].max, room));
}
