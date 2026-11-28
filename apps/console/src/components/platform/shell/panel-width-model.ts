/*
 * The panel slot's width (ACA-2434), as pure rules. The docked panel (Activity, Assistant, Help)
 * opens 460 px wide on desktop; the person drags its inner edge (or moves it with the arrow keys)
 * between 360 and 720 px, and the width is remembered for them on this device. It pushes the page,
 * never covers it, and never takes so much that the page has less than 600 px. Phones keep the
 * sheet. No React here.
 */

export const PANEL_DEFAULT_WIDTH = 460;
export const PANEL_MIN_WIDTH = 360;
export const PANEL_MAX_WIDTH = 720;
/** The page keeps at least this much beside the rail and the panel. */
export const PAGE_MIN_WIDTH = 600;
/** The rail's widest footprint (open); folded it is narrower, so this is the safe bound. */
export const RAIL_WIDTH = 240;
/** One arrow key press on the edge. */
export const PANEL_KEY_STEP = 40;

/** The widest the panel may be in this window (never below the minimum). */
export function maxPanelWidth(viewport: number): number {
  return Math.max(
    PANEL_MIN_WIDTH,
    Math.min(PANEL_MAX_WIDTH, Math.floor(viewport - RAIL_WIDTH - PAGE_MIN_WIDTH)),
  );
}

/** A width inside the allowed range for this window, whole pixels. */
export function clampPanelWidth(width: number, viewport: number): number {
  if (!Number.isFinite(width)) return Math.min(PANEL_DEFAULT_WIDTH, maxPanelWidth(viewport));
  return Math.round(Math.min(maxPanelWidth(viewport), Math.max(PANEL_MIN_WIDTH, width)));
}

/**
 * The width while dragging the inner edge. The panel sits at the inline end: on the right in a
 * left-to-right page (dragging left widens it), on the left in Arabic (dragging right widens it).
 */
export function draggedPanelWidth(
  start: number,
  fromX: number,
  toX: number,
  dir: "ltr" | "rtl",
  viewport: number,
): number {
  const delta = dir === "rtl" ? toX - fromX : fromX - toX;
  return clampPanelWidth(start + delta, viewport);
}

/** One key press on the edge: `+1` wider, `-1` narrower. */
export function steppedPanelWidth(width: number, step: 1 | -1, viewport: number): number {
  return clampPanelWidth(width + step * PANEL_KEY_STEP, viewport);
}

/** Where the width is kept: one entry per person on this device. */
export function panelWidthKey(userId: string | null): string {
  return `academorix.console.panel.width.${userId ?? "anonymous"}`;
}

/** A stored width, or null when there is none or it is not a usable number. */
export function parsePanelWidth(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= PANEL_MIN_WIDTH && n <= PANEL_MAX_WIDTH ? Math.round(n) : null;
}
