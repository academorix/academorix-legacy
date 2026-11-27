import { sport, type EventMapConfig } from "@academorix/domain";

/*
 * Two-tap tagging (row 12.24): the undo / redo stack of the tags this coach made on this
 * screen, and the event clock. Undo and redo are server writes (`voidMapEvent`); this only
 * remembers which tag each one targets. Nothing is deleted.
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

/** The tag to void and the stack after it, or null when there's nothing to undo. */
export function undoTag(h: TagHistory): { id: string; next: TagHistory } | null {
  const id = h.done.at(-1);
  if (id === undefined) return null;
  return { id, next: { done: h.done.slice(0, -1), undone: [...h.undone, id] } };
}

/** The tag to restore and the stack after it, or null when there's nothing to redo. */
export function redoTag(h: TagHistory): { id: string; next: TagHistory } | null {
  const id = h.undone.at(-1);
  if (id === undefined) return null;
  return { id, next: { done: [...h.done, id], undone: h.undone.slice(0, -1) } };
}

/** Milliseconds into the session at `now`, clamped to the session (0 before it starts). */
export function sessionClock(startsAt: string, endsAt: string, now: number): number {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  if (!Number.isFinite(start)) return 0;
  const at = Number.isFinite(end) ? Math.min(now, end) : now;
  return Math.max(0, Math.round(at - start));
}

/** Arrow-key nudge of the keyboard marker (normalised point, 2 % per press, clamped). */
export function nudge(p: { x: number; y: number }, key: string): { x: number; y: number } | null {
  const step = 0.02;
  const clamp = (v: number) => Math.min(1, Math.max(0, Math.round(v * 1000) / 1000));
  switch (key) {
    case "ArrowLeft":
      return { x: clamp(p.x - step), y: p.y };
    case "ArrowRight":
      return { x: clamp(p.x + step), y: p.y };
    case "ArrowUp":
      return { x: p.x, y: clamp(p.y - step) };
    case "ArrowDown":
      return { x: p.x, y: clamp(p.y + step) };
    default:
      return null;
  }
}

/** What `athleteEventMap` answers per sport, structurally (the profile map reads only these). */
interface SportMapView {
  sportKey: string;
  events: readonly { voided?: boolean }[];
}

/**
 * The maps an athlete's profile shows (ACA-315): sports that have an event map
 * (`sport(key).studio.eventMap`) and at least one live (not voided) tag, with the voided tags left
 * out. Who may read them is the server's answer; this only drops what there is nothing to draw for.
 */
export function profileEventMaps<V extends SportMapView>(
  views: readonly V[],
): { view: V; config: EventMapConfig; events: V["events"][number][] }[] {
  return views.flatMap((view) => {
    const config = sport(view.sportKey).studio.eventMap;
    const events = view.events.filter((e) => !e.voided);
    return config && events.length ? [{ view, config, events }] : [];
  });
}
