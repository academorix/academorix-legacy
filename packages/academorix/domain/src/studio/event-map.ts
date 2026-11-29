/**
 * Shot & event maps (row 12.24) — the sport-agnostic event model and its aggregations.
 *
 * A tagged event is `{ athleteId, eventId | fixtureId, kind, from, target, result, t }`.
 * `from` is court-normalised on the sport's map surface, attacking view:
 * x 0..1 across (left → right), y 0..1 from the target end (goal line / baseline, y = 0)
 * to half-way (y = 1). Kinds, targets, zones and the surface come from
 * `sport(key).studio.eventMap` — never from a branch on the sport's name; a sport without
 * one has no event map.
 *
 * Access (enforced by the server, not here): performance data of a minor — the athlete's
 * coaches, family and console staff only; never in marketing; kept per academy retention.
 */
import type { Id } from "../core/ids";
import { surface as surfaceOf, type Point, type SurfaceId } from "./surfaces";

export type EventResult = "success" | "fail";

export interface EventKindDef {
  key: string;
  label: string;
  /** Result words for this kind, e.g. Made / Missed, In / Out. */
  results: Readonly<Record<EventResult, string>>;
}

export interface EventTargetDef {
  key: string;
  label: string;
}

export interface EventZoneDef {
  key: string;
  label: string;
  /** Does a normalised point fall in this zone? Zones are tested in order; first match wins. */
  contains: (p: Point) => boolean;
}

export interface EventMapConfig {
  /** The surface the map is drawn on (its attacking half). */
  surface: SurfaceId;
  kinds: readonly EventKindDef[];
  targets: readonly EventTargetDef[];
  /** Ordered; the last zone should catch everything left. */
  zones: readonly EventZoneDef[];
  /**
   * The mapped area in metres (`w` across, `d` deep) and which end of the surface's long
   * (x) axis is the target end: `start` = x min, `end` = x max.
   */
  area: { w: number; d: number; target: "start" | "end" };
}

export interface MapEvent {
  id: string;
  athleteId: Id<"athlete">;
  /** The training session (`evt_`) or competition fixture (`fxt_`) the event happened in. */
  sessionId: Id<"event"> | Id<"fixture">;
  kind: string;
  from: Point;
  target: string | null;
  result: EventResult;
  /** Milliseconds from the start of the session. */
  t: number;
  /** Half, quarter or set (1-based); null when the sport has none. */
  period: number | null;
}

const inside = (p: Point) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;

/** Why an event can't be recorded for this map, or null when it can. */
export function checkMapEvent(config: EventMapConfig, e: MapEvent): string | null {
  if (!config.kinds.some((k) => k.key === e.kind)) return "Unknown event kind.";
  if (!inside(e.from)) return "The location is off the map.";
  if (e.target !== null && !config.targets.some((t) => t.key === e.target)) {
    return "Unknown target.";
  }
  if (!Number.isInteger(e.t) || e.t < 0) return "The time must be a whole, non-negative number.";
  if (e.period !== null && (!Number.isInteger(e.period) || e.period < 1)) {
    return "The period must start at 1.";
  }
  return null;
}

export function zoneOf(config: EventMapConfig, p: Point): string | null {
  return config.zones.find((z) => z.contains(p))?.key ?? null;
}

export interface EventFilter {
  athleteIds?: readonly string[];
  kinds?: readonly string[];
  zones?: readonly string[];
  periods?: readonly number[];
}

export function filterEvents(
  config: EventMapConfig,
  events: readonly MapEvent[],
  f: EventFilter,
): MapEvent[] {
  return events.filter(
    (e) =>
      (!f.athleteIds || f.athleteIds.includes(e.athleteId)) &&
      (!f.kinds || f.kinds.includes(e.kind)) &&
      (!f.periods || (e.period !== null && f.periods.includes(e.period))) &&
      (!f.zones || f.zones.includes(zoneOf(config, e.from) ?? "")),
  );
}

export interface Tally {
  attempts: number;
  successes: number;
  /** Whole percent, rounded; null with no attempts. */
  pct: number | null;
}

const tally = (events: readonly MapEvent[]): Tally => {
  const successes = events.filter((e) => e.result === "success").length;
  return {
    attempts: events.length,
    successes,
    pct: events.length ? Math.round((successes * 100) / events.length) : null,
  };
};

/** % by zone, in the config's zone order (zones with no attempts included). */
export function zoneStats(
  config: EventMapConfig,
  events: readonly MapEvent[],
): (Tally & { zone: string })[] {
  return config.zones.map((z) => ({
    zone: z.key,
    ...tally(events.filter((e) => zoneOf(config, e.from) === z.key)),
  }));
}

/** Per-session tallies in first-seen order — the trend line on a player's map. */
export function sessionTrend(events: readonly MapEvent[]): (Tally & { sessionId: string })[] {
  const ids = [...new Set(events.map((e) => e.sessionId))];
  return ids.map((sessionId) => ({
    sessionId,
    ...tally(events.filter((e) => e.sessionId === sessionId)),
  }));
}

/** Attempt counts on a cols × rows grid (row-major, row 0 at the target end) for the heat map. */
export function heatGrid(events: readonly MapEvent[], cols: number, rows: number): number[] {
  const grid: number[] = Array.from({ length: cols * rows }, () => 0);
  for (const e of events) {
    const c = Math.min(cols - 1, Math.floor(e.from.x * cols));
    const r = Math.min(rows - 1, Math.floor(e.from.y * rows));
    grid[r * cols + c] = (grid[r * cols + c] ?? 0) + 1;
  }
  return grid;
}

/**
 * The SVG `matrix(a b c d e f)` that draws the map's surface (metres, landscape) in map
 * space: x 0..area.w across, y 0..area.d deep, the target end at the top (y = 0). A tap at
 * map point (mx, my) is the event point `toEventPoint(config, mx, my)`.
 */
export function eventMapTransform(
  config: EventMapConfig,
): [number, number, number, number, number, number] {
  const f = surfaceOf(config.surface).field;
  // end: mx = sy - top, my = right - sx · start: mx = bottom - sy, my = sx - left
  return config.area.target === "end"
    ? [0, -1, 1, 0, -f.y, f.x + f.w]
    : [0, 1, -1, 0, f.y + f.h, -f.x];
}

/** A map-space point (metres, see `eventMapTransform`) as a normalised event point, clamped. */
export function toEventPoint(config: EventMapConfig, mx: number, my: number): Point {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return { x: clamp(mx / config.area.w), y: clamp(my / config.area.d) };
}

// --- Per-sport maps (geometry in metres, converted from the normalised point) ---

const MADE_MISSED = { success: "Made", fail: "Missed" } as const;
const all = (): boolean => true;

/** Football attacking half: 68 m wide × 52.5 m deep. */
const footballZone = (w: number, d: number) => (p: Point) =>
  Math.abs(p.x - 0.5) * 68 <= w / 2 && p.y * 52.5 <= d;

export const FOOTBALL_EVENT_MAP: EventMapConfig = {
  surface: "football-11-half",
  area: { w: 68, d: 52.5, target: "end" },
  kinds: [
    { key: "shot", label: "Shot", results: { success: "Goal", fail: "No goal" } },
    { key: "header", label: "Header", results: { success: "Goal", fail: "No goal" } },
  ],
  targets: [
    { key: "on_target", label: "On target" },
    { key: "off_target", label: "Off target" },
    { key: "blocked", label: "Blocked" },
  ],
  zones: [
    { key: "six_yard", label: "Six-yard box", contains: footballZone(18.32, 5.5) },
    { key: "box", label: "Penalty area", contains: footballZone(40.32, 16.5) },
    { key: "outside", label: "Outside the box", contains: all },
  ],
};

/** Basketball half court: 15 m wide × 14 m deep, rim centre 1.575 m from the baseline. */
const rimDistance = (p: Point) => Math.hypot((p.x - 0.5) * 15, p.y * 14 - 1.575);
const isCorner = (p: Point) => (p.x * 15 < 0.9 || p.x * 15 > 14.1) && p.y * 14 < 2.99;

export const BASKETBALL_EVENT_MAP: EventMapConfig = {
  surface: "basketball-half",
  area: { w: 15, d: 14, target: "start" },
  kinds: [
    { key: "shot", label: "Shot", results: MADE_MISSED },
    { key: "free_throw", label: "Free throw", results: MADE_MISSED },
  ],
  targets: [{ key: "rim", label: "Rim" }],
  zones: [
    {
      key: "paint",
      label: "Paint",
      contains: (p) => Math.abs(p.x - 0.5) * 15 <= 2.45 && p.y * 14 <= 5.8,
    },
    { key: "corner_three", label: "Corner three", contains: isCorner },
    {
      key: "above_break_three",
      label: "Above-the-break three",
      contains: (p) => rimDistance(p) > 6.75,
    },
    { key: "mid_range", label: "Mid-range", contains: all },
  ],
};

/** Tennis: the receiver's half, 10.97 m wide × 11.885 m deep, net at y = 1. */
export const TENNIS_EVENT_MAP: EventMapConfig = {
  surface: "tennis",
  area: { w: 10.97, d: 11.885, target: "start" },
  kinds: [
    { key: "serve", label: "Serve", results: { success: "In", fail: "Out" } },
    { key: "winner", label: "Groundstroke", results: { success: "Winner", fail: "Error" } },
  ],
  targets: [
    { key: "wide", label: "Wide" },
    { key: "body", label: "Body" },
    { key: "t", label: "T" },
  ],
  zones: [
    // Service boxes span 6.40 m from the net, between the singles sidelines (8.23 m).
    {
      key: "deuce_box",
      label: "Deuce service box",
      contains: (p) => p.y * 11.885 >= 5.485 && p.x >= 0.5 && Math.abs(p.x - 0.5) * 10.97 <= 4.115,
    },
    {
      key: "ad_box",
      label: "Ad service box",
      contains: (p) => p.y * 11.885 >= 5.485 && p.x < 0.5 && Math.abs(p.x - 0.5) * 10.97 <= 4.115,
    },
    { key: "deep", label: "Back court", contains: all },
  ],
};
