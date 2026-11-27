import { toEventPoint, zoneOf, type EventMapConfig, type Point } from "@academorix/domain";

/*
 * Two-tap tagging on the coach's phone (ACA-315, row 12.24) — the same rules as the console's
 * event-map-model.ts (apps share types and data, not components): undo / redo are server writes
 * (`voidMapEvent`), this only remembers which tag each one targets; nothing is deleted.
 */

export interface TagHistory {
  /** Live tags, oldest first; undo voids the last. */
  done: readonly string[];
  /** Voided by undo, most recent last; redo restores the last. */
  undone: readonly string[];
}

export const emptyHistory: TagHistory = { done: [], undone: [] };

/** A new tag clears the redo stack, like any editor. */
export const pushTag = (h: TagHistory, id: string): TagHistory => ({
  done: [...h.done, id],
  undone: [],
});

/** The tag to void (undo) or restore (redo) and the stack after it, or null when there's none. */
export function stepTag(
  h: TagHistory,
  dir: "undo" | "redo",
): { id: string; next: TagHistory } | null {
  if (dir === "undo") {
    const id = h.done.at(-1);
    return id === undefined
      ? null
      : { id, next: { done: h.done.slice(0, -1), undone: [...h.undone, id] } };
  }
  const id = h.undone.at(-1);
  return id === undefined
    ? null
    : { id, next: { done: [...h.done, id], undone: h.undone.slice(0, -1) } };
}

/** Milliseconds into the session at `now`, clamped to the session (0 before it starts). */
export function sessionClock(startsAt: string, endsAt: string, now: number): number {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  if (!Number.isFinite(start)) return 0;
  const at = Number.isFinite(end) ? Math.min(now, end) : now;
  return Math.max(0, Math.round(at - start));
}

/** Run-off margin around the mapped area, in metres (same as the console map). */
export const mapMargin = (config: EventMapConfig) => Math.max(config.area.w, config.area.d) * 0.03;

/**
 * A tap at (`px`, `py`) on a view `width` points wide that shows the whole map (area + margin,
 * aspect kept) as a normalised event point.
 */
export function tapToEventPoint(
  config: EventMapConfig,
  width: number,
  px: number,
  py: number,
): Point {
  const m = mapMargin(config);
  const scale = (config.area.w + 2 * m) / width;
  return toEventPoint(config, px * scale - m, py * scale - m);
}

/** The period chips, like the console's PERIODS select: none, then 1 to 4. */
export const TAG_PERIODS = ["", "1", "2", "3", "4"] as const;
export type TagPeriod = (typeof TAG_PERIODS)[number];

/** The period a tag is saved with: null for none, else 1 to 4. */
export const periodOf = (p: TagPeriod): number | null => (p === "" ? null : Number(p));

const SAMPLES = 48;

/**
 * Where "Pick a zone" puts the pending point (screen-reader tagging): the centre of the zone's
 * area on the map, as the zones themselves classify it (first matching zone wins). A zone whose
 * centre falls outside it (an L or ring shape) gets its own point nearest that centre. Null when
 * no point of the map is in the zone.
 */
export function zoneCentre(config: EventMapConfig, zone: string): Point | null {
  const inside: Point[] = [];
  for (let i = 0; i < SAMPLES; i++)
    for (let j = 0; j < SAMPLES; j++) {
      const p = { x: (i + 0.5) / SAMPLES, y: (j + 0.5) / SAMPLES };
      if (zoneOf(config, p) === zone) inside.push(p);
    }
  if (!inside.length) return null;
  const c = {
    x: inside.reduce((a, p) => a + p.x, 0) / inside.length,
    y: inside.reduce((a, p) => a + p.y, 0) / inside.length,
  };
  if (zoneOf(config, c) === zone) return c;
  let best = inside[0]!;
  let bestD = Infinity;
  for (const p of inside) {
    const dd = (p.x - c.x) ** 2 + (p.y - c.y) ** 2;
    if (dd < bestD) {
      best = p;
      bestD = dd;
    }
  }
  return best;
}
