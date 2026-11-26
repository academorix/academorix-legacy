import type { CoachNote, CoachNoteList } from "@academorix/api";
import type { Id } from "@academorix/domain";

import { ALL } from "../pickers/types";

/*
 * The coaches' notes feed, the pure parts: the team filter's value, the loaded pages as one list
 * and the notes grouped by the day they were written. What the feed contains is the server's
 * answer for the caller's grants (`GET /development/notes`); nothing here filters notes out.
 */

/** The team filter's "all my teams" value: the pickers' own "All …" id. */
export const ALL_TEAMS = ALL;

/** The `teamId` sent: none for "all my teams" (the server still intersects with the caller's grants). */
export function teamIdOf(filter: string): Id<"team"> | null {
  return filter === ALL_TEAMS ? null : (filter as Id<"team">);
}

/** The loaded pages as one list, in the server's order. A note on two pages is listed once. */
export function flattenNotes(pages: readonly Pick<CoachNoteList, "items">[]): CoachNote[] {
  const seen = new Set<string>();
  const out: CoachNote[] = [];
  for (const page of pages)
    for (const n of page.items) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      out.push(n);
    }
  return out;
}

export interface DayGroup {
  /** What `dayOf` made of the notes' time: the academy's calendar day, as the screen words it. */
  day: string;
  notes: readonly CoachNote[];
}

/**
 * Consecutive notes written on the same day under one heading. `dayOf` is the screen's own date
 * formatter (the academy's time zone), so the model holds no clock or zone of its own.
 */
export function groupByDay(
  notes: readonly CoachNote[],
  dayOf: (iso: string) => string,
): DayGroup[] {
  const out: { day: string; notes: CoachNote[] }[] = [];
  for (const n of notes) {
    const day = dayOf(n.createdAt);
    const last = out[out.length - 1];
    if (last && last.day === day) last.notes.push(n);
    else out.push({ day, notes: [n] });
  }
  return out;
}
