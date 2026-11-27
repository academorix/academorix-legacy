/*
 * The venue tools' pure rules (agent/tools/venue.ts, ACA-1512): what the model may read of the
 * academy's facilities. Explicit allow-lists, copied into fresh objects, so the model cannot quote
 * what it was never sent:
 * - a booking is its time, kind, status, space, branch, headcount and the KIND of customer
 *   ("member", "public", "team" …) — never the customer's name, email, phone or user id, the
 *   free-text title or cancel reason (either can carry a person's name), an order or record id;
 * - occupancy is minutes used / available and the share per space, and the hire count — the
 *   revenue is left out (a figure the person reads in Facilities → Utilisation, in its currency).
 * Pure.
 */

/** The parts of facilities' `BookingViewWire` the allow-list reads. */
export interface BookingLike {
  kind: string;
  status: string;
  start: string;
  end: string;
  headcount: number;
  customer: { kind: string };
  /** The space's label ("Pitch 1"); a place, never a person. */
  label: string;
  branchName: string;
  timeZone: string;
}

export interface BookingFact {
  start: string;
  end: string;
  timeZone: string;
  kind: string;
  status: string;
  space: string;
  branch: string;
  headcount: number;
  customerKind: string;
}

/** At most this many bookings reach the model (newest window first is the caller's choice). */
export const MAX_BOOKING_FACTS = 60;

export function bookingFacts(items: readonly BookingLike[]): {
  bookings: BookingFact[];
  shown: number;
  total: number;
} {
  const bookings = items.slice(0, MAX_BOOKING_FACTS).map((b) => ({
    start: b.start,
    end: b.end,
    timeZone: b.timeZone,
    kind: b.kind,
    status: b.status,
    space: b.label,
    branch: b.branchName,
    headcount: b.headcount,
    customerKind: b.customer.kind,
  }));
  return { bookings, shown: bookings.length, total: items.length };
}

/** The parts of facilities' utilisation answer the allow-list reads. */
export interface UtilisationLike {
  from: string;
  to: string;
  totals: { availableMinutes: number; usedMinutes: number; hireCount: number };
  rows: readonly {
    name: string;
    availableMinutes: number;
    usedMinutes: number;
    hireCount: number;
  }[];
}

/** Whole percent of minutes used, half up on integers (0 when nothing was available). */
export const percentUsed = (used: number, available: number): number =>
  available <= 0 ? 0 : Math.floor((200 * used + available) / (2 * available));

export function occupancyFacts(u: UtilisationLike) {
  return {
    from: u.from,
    to: u.to,
    totals: {
      usedMinutes: u.totals.usedMinutes,
      availableMinutes: u.totals.availableMinutes,
      percentUsed: percentUsed(u.totals.usedMinutes, u.totals.availableMinutes),
      hireCount: u.totals.hireCount,
    },
    spaces: u.rows.map((r) => ({
      space: r.name,
      usedMinutes: r.usedMinutes,
      availableMinutes: r.availableMinutes,
      percentUsed: percentUsed(r.usedMinutes, r.availableMinutes),
      hireCount: r.hireCount,
    })),
  };
}

/** The window a venue read covers: `days` from `now` (1–14 ahead for bookings, 1–90 back). */
export function windowOf(
  now: Date,
  days: number,
  direction: "ahead" | "back",
): { from: string; to: string } {
  const ms = days * 86_400_000;
  return direction === "ahead"
    ? { from: now.toISOString(), to: new Date(now.getTime() + ms).toISOString() }
    : { from: new Date(now.getTime() - ms).toISOString(), to: now.toISOString() };
}

export const NO_FACILITIES_ACCESS =
  "You can't see the academy's facilities: that needs the Facilities view permission.";
