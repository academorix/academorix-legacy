import type { PrivateBookingView } from "@academorix/api";
import type { Iso } from "@academorix/domain";

/** The server takes 1–3 preferred times per request. */
export const MAX_PREFERRED_SLOTS = 3;

/** Turn a preferred time on or off (at most three), kept earliest first. */
export function toggleSlot(selected: readonly Iso[], iso: Iso): Iso[] {
  if (selected.includes(iso)) return selected.filter((x) => x !== iso);
  if (selected.length >= MAX_PREFERRED_SLOTS) return [...selected];
  return [...selected, iso].sort();
}

/** Booked private sessions not yet over, soonest first (the board lists newest first). */
export function upcomingPrivate(
  bookings: readonly PrivateBookingView[],
  now: Date,
  limit = 5,
): PrivateBookingView[] {
  return bookings
    .filter((b) => b.status === "booked" && new Date(b.endsAt).getTime() > now.getTime())
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .slice(0, limit);
}
