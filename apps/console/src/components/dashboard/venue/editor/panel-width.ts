/*
 * The sizes of the editor's two docked panels (W5), as pure rules so they are tested without a browser.
 * The secondary sidebar (the library and the spaces) is 320 px and resizes from 280 to 420; the aside is 360 px
 * and resizes from 320 to 480. The surface is never narrower than 640 px: when both panels do not fit, the one
 * just opened stays and the other closes. Below the width where even one panel at its narrowest leaves 640 px,
 * both panels become one bottom sheet (W10).
 */

export interface PanelSpec {
  min: number;
  max: number;
  default: number;
}

export const LIST_PANEL: PanelSpec = { min: 280, max: 420, default: 320 };
export const ASIDE_PANEL: PanelSpec = { min: 320, max: 480, default: 360 };

/** The surface (the plan and the 3D scene) never gets narrower than this. */
export const SURFACE_MIN = 640;

/** The editor's own width (the space beside the rail) under which the panels are a bottom sheet instead. */
export const SHEET_BELOW = SURFACE_MIN + Math.min(LIST_PANEL.min, ASIDE_PANEL.min);

/** Storage keys (the person's choice; the page kind is the editor, so the keys name it). */
export const KEYS = {
  listWidth: "academorix.venueEditor.list.width",
  asideWidth: "academorix.venueEditor.aside.width",
  listOpen: "academorix.venueEditor.list.open",
  asideOpen: "academorix.venueEditor.aside.open",
} as const;

/** A width kept inside the panel's limits, whole pixels; anything that is not a number gives the default. */
export function clampWidth(spec: PanelSpec, value: number): number {
  if (!Number.isFinite(value)) return spec.default;
  return Math.min(spec.max, Math.max(spec.min, Math.round(value)));
}

/** A stored width ("360") as a width: unreadable or missing gives the default. */
export function parseWidth(spec: PanelSpec, raw: string | null): number {
  if (raw === null || raw.trim() === "") return spec.default;
  return clampWidth(spec, Number(raw));
}

/** A stored flag ("1" / "0") as open or closed; missing means the panel's default (open). */
export function parseOpen(raw: string | null, fallback = true): boolean {
  return raw === null ? fallback : raw === "1";
}

/** The widest this panel can be while the surface keeps its 640 px beside the other panel (open or not). */
export function widthLimit(spec: PanelSpec, container: number, otherOpenWidth: number): number {
  return Math.min(spec.max, Math.max(0, container - SURFACE_MIN - otherOpenWidth));
}

/** Whether both widths and the surface's minimum fit in the editor's width. */
export function fitsBeside(container: number, ...openWidths: number[]): boolean {
  return container - openWidths.reduce((sum, w) => sum + w, 0) >= SURFACE_MIN;
}

/** The editor is too narrow for docked panels: both become one bottom sheet. */
export function needsSheet(container: number): boolean {
  return container < SHEET_BELOW;
}

export interface PanelsInput {
  container: number;
  list: { open: boolean; width: number };
  aside: { open: boolean; width: number };
  /** The panel the person opened last; it stays when both do not fit. */
  winner: "list" | "aside";
}

/** Which panels are really open: both, unless that leaves the surface under 640 px; then only the winner. */
export function reconcileOpen(i: PanelsInput): { list: boolean; aside: boolean } {
  const list = i.list.open;
  const aside = i.aside.open;
  if (list && aside && !fitsBeside(i.container, i.list.width, i.aside.width)) {
    return i.winner === "list" ? { list: true, aside: false } : { list: false, aside: true };
  }
  return { list, aside };
}

/**
 * A panel's width after a drag or a key press: the old width moved by `delta` pixels, kept inside both the
 * panel's own limits and the room left for the surface.
 */
export function resized(
  spec: PanelSpec,
  current: number,
  delta: number,
  container: number,
  otherOpenWidth: number,
): number {
  const limit = Math.max(spec.min, widthLimit(spec, container, otherOpenWidth));
  return Math.min(limit, Math.max(spec.min, Math.round(current + delta)));
}

/**
 * The sign that turns a physical horizontal movement (+ is to the right) into growth of a panel: the start
 * panel grows when its inner edge moves toward the end, the end panel when its edge moves toward the start,
 * and the sides swap in a right-to-left page (W11).
 */
export function growSign(side: "start" | "end", dir: "ltr" | "rtl"): 1 | -1 {
  const towardEnd = dir === "rtl" ? -1 : 1;
  return (side === "start" ? towardEnd : -towardEnd) as 1 | -1;
}
