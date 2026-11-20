import type { EntityKind, EntityRef } from "@academorix/oversight-api";

/*
 * The work-surface layout (UI standard "the work-surface layout", rules W1 to W12), as pure
 * functions: how wide the two docked panels may be and when they give way, what is remembered
 * of them, what a press on a mark selects, which marks pulse and how a list row and a mark
 * stay in step. Nothing here reads the page: `components/work-surface/` draws it, and
 * `work-surface.test.ts` holds the rules.
 */

/* ---------------------------------------------------------------------------------------- */
/* Panels (W5): sizes, the 640 px rule, what is remembered                                    */
/* ---------------------------------------------------------------------------------------- */

export type PanelSide = "start" | "end";

export interface PanelSpec {
  readonly default: number;
  readonly min: number;
  readonly max: number;
}

/** The secondary sidebar (start side) and the aside (end side), in px. */
export const PANELS: Record<PanelSide, PanelSpec> = {
  start: { default: 320, min: 280, max: 420 },
  end: { default: 360, min: 320, max: 480 },
};

/** The surface is never narrower than this: when both panels do not fit, one gives way. */
export const MIN_SURFACE = 640;

export interface PanelState {
  open: boolean;
  width: number;
}
export interface SurfaceMemory {
  start: PanelState;
  end: PanelState;
}

export const clampWidth = (side: PanelSide, width: number): number => {
  const spec = PANELS[side];
  return Math.min(
    spec.max,
    Math.max(spec.min, Math.round(Number.isFinite(width) ? width : spec.default)),
  );
};

export const defaultMemory = (): SurfaceMemory => ({
  start: { open: true, width: PANELS.start.default },
  end: { open: true, width: PANELS.end.default },
});

const other = (side: PanelSide): PanelSide => (side === "start" ? "end" : "start");
const taken = (m: SurfaceMemory) =>
  (m.start.open ? m.start.width : 0) + (m.end.open ? m.end.width : 0);

/** The width the surface keeps for itself, beside the panels that are open. */
export const surfaceWidth = (total: number, m: SurfaceMemory): number => total - taken(m);

/**
 * Whether the panels dock at this width. Under it (phones, narrow tablets) the surface is the
 * whole screen and the list is a bottom sheet (W10): not even the narrowest panel leaves the
 * surface its 640 px.
 */
export const layoutMode = (total: number): "docked" | "sheet" =>
  total >= MIN_SURFACE + PANELS.start.min ? "docked" : "sheet";

/** The widest a panel may be right now: its own limit, and what leaves the surface 640 px. */
export function widestFor(side: PanelSide, total: number, m: SurfaceMemory): number {
  const room = total - MIN_SURFACE - (m[other(side)].open ? m[other(side)].width : 0);
  return Math.max(0, Math.min(PANELS[side].max, room));
}

/**
 * Makes a remembered state fit the width: when both panels do not leave the surface 640 px the
 * one that was not just asked for closes; a panel that does not fit alone narrows to its
 * minimum or closes. `keep` is the panel the person is working with (it stays).
 */
export function fitMemory(
  total: number,
  memory: SurfaceMemory,
  keep: PanelSide = "start",
): SurfaceMemory {
  const m: SurfaceMemory = { start: { ...memory.start }, end: { ...memory.end } };
  if (m.start.open && m.end.open && surfaceWidth(total, m) < MIN_SURFACE)
    m[other(keep)].open = false;
  for (const side of ["start", "end"] as const) {
    if (!m[side].open) continue;
    const room = widestFor(side, total, m);
    if (room < PANELS[side].min) m[side].open = false;
    else m[side].width = Math.min(m[side].width, room);
  }
  return m;
}

/** Opens or closes a panel; opening one closes the other when both do not fit. */
export function setPanelOpen(
  total: number,
  memory: SurfaceMemory,
  side: PanelSide,
  open: boolean,
): SurfaceMemory {
  const m: SurfaceMemory = {
    start: { ...memory.start },
    end: { ...memory.end },
  };
  m[side].open = open;
  return open ? fitMemory(total, m, side) : m;
}

export const togglePanel = (total: number, memory: SurfaceMemory, side: PanelSide) =>
  setPanelOpen(total, memory, side, !memory[side].open);

/** A drag or key press on a panel's edge: clamped to its limits and to the surface's 640 px. */
export function resizePanel(
  total: number,
  memory: SurfaceMemory,
  side: PanelSide,
  width: number,
): SurfaceMemory {
  const m: SurfaceMemory = { start: { ...memory.start }, end: { ...memory.end } };
  const widest = Math.max(PANELS[side].min, widestFor(side, total, m));
  m[side].width = Math.min(clampWidth(side, width), widest);
  return m;
}

/** What is remembered, per person and kind of page. Ids and numbers only. */
export const surfaceKey = (personId: string, kind: string) =>
  `academorix.oversight.surface.${kind}.${personId}`;

export function parseMemory(raw: string | null): SurfaceMemory {
  const fallback = defaultMemory();
  if (!raw) return fallback;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return fallback;
    const read = (side: PanelSide): PanelState => {
      const part = (value as Record<string, unknown>)[side];
      if (typeof part !== "object" || part === null) return fallback[side];
      const { open, width } = part as { open?: unknown; width?: unknown };
      return {
        open: typeof open === "boolean" ? open : fallback[side].open,
        width: typeof width === "number" ? clampWidth(side, width) : fallback[side].width,
      };
    };
    return { start: read("start"), end: read("end") };
  } catch {
    return fallback;
  }
}

export const serialiseMemory = (m: SurfaceMemory): string =>
  JSON.stringify({
    start: { open: m.start.open, width: m.start.width },
    end: { open: m.end.open, width: m.end.width },
  });

/* ---------------------------------------------------------------------------------------- */
/* The rail (W1)                                                                              */
/* ---------------------------------------------------------------------------------------- */

/** Remembered for work surfaces only: the rail pinned open on one. */
export const RAIL_PIN_KEY = "academorix.oversight.surface.rail-pinned";

/**
 * Whether the rail is open in the page's flow: the person's own state off a work surface; on
 * one it is folded to icons unless they pinned it (hover or its button open it over the
 * content without pushing, which is not this).
 */
export const railOpenFor = (onSurface: boolean, own: boolean, pinned: boolean): boolean =>
  onSurface ? pinned : own;

/* ---------------------------------------------------------------------------------------- */
/* What a press selects (W7, W9)                                                              */
/* ---------------------------------------------------------------------------------------- */

export type SelectionKind =
  | "academy"
  | "area"
  | "office"
  | "inspection"
  | "venue"
  | "cell"
  | "gap"
  | "reach"
  | "zone";

export interface Selection {
  kind: SelectionKind;
  id: string;
}

const SELECTION_KINDS: readonly SelectionKind[] = [
  "academy",
  "area",
  "office",
  "inspection",
  "venue",
  "cell",
  "gap",
  "reach",
  "zone",
];

/** The kinds of record the aside can show as a record; the rest are figures of the map. */
export const ENTITY_SELECTION: readonly SelectionKind[] = [
  "academy",
  "area",
  "office",
  "inspection",
];

export const formatSelection = (s: Selection): string => `${s.kind}:${s.id}`;

export function parseSelection(raw: string | null): Selection | null {
  if (!raw) return null;
  const at = raw.indexOf(":");
  const kind = raw.slice(0, at) as SelectionKind;
  const id = raw.slice(at + 1);
  return at > 0 && id && SELECTION_KINDS.includes(kind) ? { kind, id } : null;
}

export const sameSelection = (a: Selection | null, b: Selection | null): boolean =>
  a === b || (a !== null && b !== null && a.kind === b.kind && a.id === b.id);

/** The record behind a selection, when it is one the aside shows as a record. */
export function entityRefOf(s: Selection): EntityRef | null {
  return ENTITY_SELECTION.includes(s.kind) ? { kind: s.kind as EntityKind, id: s.id } : null;
}

/** A record the app would open as a drawer, which on a work surface opens in the aside. */
export const redirectsToAside = (ref: EntityRef): boolean =>
  ref.kind === "academy" ||
  ref.kind === "area" ||
  ref.kind === "office" ||
  ref.kind === "inspection";

/** A pin's id (the map's own ids) as what it selects. */
export function pinSelection(pinId: string): Selection | null {
  const part = (prefix: string) => (pinId.startsWith(prefix) ? pinId.slice(prefix.length) : null);
  const academy = part("academy:");
  // `academy:<academy>:<branch>`: a branch selects its academy.
  if (academy) return { kind: "academy", id: academy.split(":")[0]! };
  const inspection = part("inspection:");
  if (inspection) return { kind: "inspection", id: inspection };
  const office = part("office:");
  if (office) return { kind: "office", id: office };
  const area = part("area:");
  if (area) return { kind: "area", id: area };
  const gap = part("gap:");
  if (gap) return { kind: "gap", id: gap };
  const venue = part("venue:");
  if (venue) return { kind: "venue", id: venue };
  return null;
}

/** A ring: an office's ring (`wide`) selects the office, an area's selects the area. */
export const clusterSelection = (kind: "cluster" | "wide", id: string): Selection => ({
  kind: kind === "wide" ? "office" : "area",
  id,
});

/** A shape: a zone (`zone:`), a venue's reach (`reach:`) or one of the heat layer's cells. */
export function shapeSelection(shapeId: string): Selection {
  if (shapeId.startsWith("zone:")) return { kind: "zone", id: shapeId.slice(5) };
  if (shapeId.startsWith("reach:")) return { kind: "reach", id: shapeId.slice(6) };
  return { kind: "cell", id: shapeId };
}

/**
 * The key a list row and a mark share, so one lights the other: an academy's pins (one per
 * branch) and its row are `academy:<id>`.
 */
export const markKey = (s: Selection): string => formatSelection(s);
export function markKeyOfPin(pinId: string): string {
  const s = pinSelection(pinId);
  return s ? markKey(s) : pinId;
}

/* ---------------------------------------------------------------------------------------- */
/* Pin states (W9)                                                                            */
/* ---------------------------------------------------------------------------------------- */

/** At most this many marks pulse in view; past it the ring that holds them carries the signal. */
export const MAX_PULSING = 12;
/** The ring pulse: soft, 2 s, the only loop. */
export const PULSE_MS = 2000;
/** Pins arrive once per load: each scales in over `ARRIVE_ITEM_MS`, staggered, 600 ms in all. */
export const ARRIVE_TOTAL_MS = 600;
export const ARRIVE_ITEM_MS = 280;

/** When the `index`-th of `count` marks starts its arrival (ms after the first). */
export function arrivalDelay(index: number, count: number): number {
  if (count <= 1) return 0;
  const spread = ARRIVE_TOTAL_MS - ARRIVE_ITEM_MS;
  return Math.round((Math.min(Math.max(index, 0), count - 1) / (count - 1)) * spread);
}

export interface PulseCandidate {
  id: string;
  at: readonly [number, number];
  attention: boolean;
  /** Lower first: the most urgent keeps its pulse when more than `max` are in view. */
  rank: number;
}

/** True when a point is inside what the map shows (west, south, east, north). */
const within = (
  at: readonly [number, number],
  b: readonly [number, number, number, number] | null,
) => b === null || (at[0] >= b[0] && at[0] <= b[2] && at[1] >= b[1] && at[1] <= b[3]);

/** The ids that pulse: those that need attention and are in view, the most urgent `max` of them. */
export function pulsingIds(
  marks: readonly PulseCandidate[],
  bounds: readonly [number, number, number, number] | null,
  max: number = MAX_PULSING,
): Set<string> {
  return new Set(
    marks
      .filter((m) => m.attention && within(m.at, bounds))
      .sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id))
      .slice(0, max)
      .map((m) => m.id),
  );
}

export type MarkState = "rest" | "hover" | "selected" | "dimmed";

/**
 * What a mark looks like: selected (solid ring, its label shown), lit by the pointer or the
 * keyboard (glow ring and card), or dimmed a little because another mark is selected.
 */
export function markState(
  key: string,
  hoverKey: string | null,
  selectedKey: string | null,
): MarkState {
  if (selectedKey === key) return "selected";
  if (hoverKey === key) return "hover";
  return selectedKey !== null ? "dimmed" : "rest";
}

/* ---------------------------------------------------------------------------------------- */
/* The list twin (W9): hover and choice in step                                               */
/* ---------------------------------------------------------------------------------------- */

/** One key the pointer or focus is on, read by the list rows and by the marks. */
export interface HoverStore {
  get: () => string | null;
  set: (key: string | null) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createHoverStore(): HoverStore {
  let current: string | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (key) => {
      if (key === current) return;
      current = key;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Choosing a row: it selects, and the map flies to it when it has a place. */
export function choose(
  selection: Selection,
  at: readonly [number, number] | null,
): { selection: Selection; flyTo: readonly [number, number] | null } {
  return { selection, flyTo: at };
}

/** Escape clears the selection (W7); nothing else. */
export const clearsSelection = (key: string, selected: Selection | null): boolean =>
  key === "Escape" && selected !== null;

/* ---------------------------------------------------------------------------------------- */
/* The scale bar (W8: the scale sits at the bottom start corner)                              */
/* ---------------------------------------------------------------------------------------- */

/** Metres one screen pixel covers at a latitude and zoom (MapLibre's 512 px tiles). */
export const metresPerPixel = (latitude: number, zoom: number): number =>
  (40075016.686 * Math.cos((latitude * Math.PI) / 180)) / (512 * 2 ** zoom);

/** A round distance (1, 2 or 5 times a power of ten) that fits in `maxPx`, and its width. */
export function scaleBar(metresPerPx: number, maxPx = 100): { metres: number; px: number } {
  if (!(metresPerPx > 0)) return { metres: 0, px: 0 };
  const max = metresPerPx * maxPx;
  const power = 10 ** Math.floor(Math.log10(max));
  const lead = max / power;
  const step = lead >= 5 ? 5 : lead >= 2 ? 2 : 1;
  const metres = step * power;
  return { metres, px: Math.round(metres / metresPerPx) };
}
