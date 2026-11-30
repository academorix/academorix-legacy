/**
 * Coach utilisation and venue occupancy — "are we using the people and places we pay for?"
 *
 *   coach utilisation   sessions delivered / session capacity for the period. Capacity is
 *                       a weekly session allowance per staff title (tenant-configurable;
 *                       the defaults below until staff contracts carry hours).
 *   venue occupancy     athletes who turned up / squad capacity, per delivered session,
 *                       averaged per venue. Facility time utilisation (hours booked vs
 *                       open) is the facilities module's report — linked, not repeated.
 */
import type { StaffTitle } from "../people/people";

export const DEFAULT_WEEKLY_SESSION_CAPACITY: Readonly<Record<StaffTitle, number>> = {
  head_coach: 12,
  coach: 10,
  assistant_coach: 8,
  front_desk: 0,
  admin: 0,
};

export type SessionOutcome = "delivered" | "cancelled" | "scheduled";

export interface CoachSessionFact {
  coachIds: readonly string[];
  outcome: SessionOutcome;
  minutes: number;
}

export interface CoachUtilisationRow {
  coachId: string;
  name: string;
  title: StaffTitle;
  delivered: number;
  cancelled: number;
  scheduled: number;
  deliveredMinutes: number;
  capacity: number;
  /** delivered / capacity (can pass 1 — overtime is worth seeing). Null with no capacity. */
  utilisation: number | null;
}

export function coachUtilisation(
  coaches: readonly { id: string; name: string; title: StaffTitle; weeklyCapacity?: number }[],
  sessions: readonly CoachSessionFact[],
  weeks: number,
): CoachUtilisationRow[] {
  return coaches
    .map((c) => {
      const mine = sessions.filter((s) => s.coachIds.includes(c.id));
      const delivered = mine.filter((s) => s.outcome === "delivered");
      const capacity = Math.round(
        (c.weeklyCapacity ??
          DEFAULT_WEEKLY_SESSION_CAPACITY[c.title] ??
          DEFAULT_WEEKLY_SESSION_CAPACITY.coach) * weeks,
      );
      return {
        coachId: c.id,
        name: c.name,
        title: c.title,
        delivered: delivered.length,
        cancelled: mine.filter((s) => s.outcome === "cancelled").length,
        scheduled: mine.filter((s) => s.outcome === "scheduled").length,
        deliveredMinutes: delivered.reduce((n, s) => n + s.minutes, 0),
        capacity,
        utilisation: capacity > 0 ? delivered.length / capacity : null,
      };
    })
    .sort((a, b) => (b.utilisation ?? -1) - (a.utilisation ?? -1) || a.name.localeCompare(b.name));
}

export interface VenueSessionFact {
  venue: string;
  capacity: number;
  attendees: number;
  rostered: number;
}

export interface VenueOccupancyRow {
  venue: string;
  sessions: number;
  attendees: number;
  capacity: number;
  /** attendees / capacity across the venue's sessions. */
  occupancy: number | null;
  /** rostered / capacity — how full the squads are on paper. */
  rosterFill: number | null;
  avgAttendees: number;
}

/** "Downtown Sports Park · Pitch 2" → "Downtown Sports Park". */
export const venueSite = (venue: string): string => venue.split(" · ")[0]!.trim();

export function venueOccupancy(sessions: readonly VenueSessionFact[]): VenueOccupancyRow[] {
  const by = new Map<string, VenueSessionFact[]>();
  for (const s of sessions) {
    const xs = by.get(s.venue) ?? [];
    xs.push(s);
    by.set(s.venue, xs);
  }
  return [...by.entries()]
    .map(([venue, xs]) => {
      const attendees = xs.reduce((n, s) => n + s.attendees, 0);
      const capacity = xs.reduce((n, s) => n + s.capacity, 0);
      const rostered = xs.reduce((n, s) => n + s.rostered, 0);
      return {
        venue,
        sessions: xs.length,
        attendees,
        capacity,
        occupancy: capacity ? attendees / capacity : null,
        rosterFill: capacity ? rostered / capacity : null,
        avgAttendees: xs.length ? attendees / xs.length : 0,
      };
    })
    .sort((a, b) => (b.occupancy ?? -1) - (a.occupancy ?? -1));
}
