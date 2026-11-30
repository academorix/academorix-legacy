/*
 * The spoken label of an event card (src/components/event-card/event-card.tsx), kept out of the component so it is
 * tested without rendering. No React, no native imports.
 *
 * It names what the card shows: the kind, the title, the team, the sport, the time, the venue, and
 * then the one thing that changes the row: cancelled, or the result of a played match. Empty parts
 * (a venue not set yet) are left out so the sentence has no gaps.
 */

export interface EventCardSpokenParts {
  kind: string;
  title: string;
  team: string;
  sport: string;
  /** The time range, already formatted for the member's locale. */
  when: string;
  venue: string;
  /** The word for a cancelled session; given only when the session is cancelled. */
  cancelled?: string | null;
  /** "Win 3–1": given only for a played match that is not cancelled. */
  result?: string | null;
}

/** "Match, Cup tie, U12 Hawks, Football, 10:00 – 11:30, North pitch, Cancelled". */
export function eventCardSpoken(parts: EventCardSpokenParts): string {
  return [
    parts.kind,
    parts.title,
    parts.team,
    parts.sport,
    parts.when,
    parts.venue,
    parts.cancelled ?? null,
    parts.cancelled ? null : (parts.result ?? null),
  ]
    .filter((p): p is string => typeof p === "string" && p.trim() !== "")
    .join(", ");
}
