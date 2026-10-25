import { allowedOn } from "../../lib/relations";
import type { AuthData } from "../../lib/auth-data";
import { can } from "../../lib/authz";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { settings } from "~encore/clients";

import { RosterRow, SessionBookingRow, type Event } from "./entities";
import { callerLinks, loadCalendar } from "./model";

/*
 * Helpers shared by session bookings (bookings.ts) and waitlists (waitlist.ts, spec 058 E.39):
 * who may act for an athlete, whether the academy funds bookings, the session as commerce prices
 * it, live seat counts and roster names.
 */

export const manages = (a: AuthData, e: Event) => can(a, "events.manage", e.scopePath);

/**
 * `booking.funding` (commerce's setting): bookings draw on session entitlements, or only take a
 * seat. Unreadable settings refuse the booking rather than hand out an unfunded seat.
 */
export async function fundsBookings(tenantId: string): Promise<boolean> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "booking." });
    return entries.find((x) => x.key === "booking.funding")?.value === "entitlements";
  } catch {
    throw APIError.unavailable("Bookings are unavailable for a moment; try again");
  }
}

/** The session as commerce prices it: kind, programme, venues, coaches, day in the academy zone. */
export async function fundingSession(em: EntityManager, tenantId: string, e: Event) {
  const { timeZone } = await loadCalendar(em, tenantId);
  return {
    sessionId: e.id,
    kind: e.kind,
    scopePath: e.scopePath,
    resourceIds: [...(e.resourceIds ?? [])],
    coachIds: [...(e.coachStaffIds ?? [])],
    startsAt: e.startsAt.toISOString(),
    // en-CA formats as YYYY-MM-DD.
    date: new Intl.DateTimeFormat("en-CA", { timeZone }).format(e.startsAt),
  };
}

/** A guardian for their own child, the athlete for themself, or a manager of the session. */
export async function mayActFor(em: EntityManager, a: AuthData, e: Event, athleteId: string) {
  if (manages(a, e)) return true;
  const links = await callerLinks(em, a);
  return allowedOn(
    a,
    "rsvp.respond",
    { type: "athlete", id: athleteId, scopePath: e.scopePath, ownerIds: [athleteId] },
    { childIds: links.childIds, athleteId: links.athleteId },
  );
}

export const liveCount = (em: EntityManager, eventId: string) =>
  em.count(
    SessionBookingRow,
    { eventId: eventId as never, status: "booked" },
    {
      filters: { scope: false },
    },
  );

export async function rosterNames(
  em: EntityManager,
  teamId: string,
  athleteIds: readonly string[],
) {
  if (!athleteIds.length) return new Map<string, string>();
  const rows = await em.find(RosterRow, {
    teamId: teamId as never,
    athleteId: { $in: [...athleteIds] as never[] },
  });
  return new Map(rows.map((r) => [r.athleteId as string, `${r.firstName} ${r.lastName}`.trim()]));
}
