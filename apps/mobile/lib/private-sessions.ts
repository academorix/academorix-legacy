import type { PrivateBookingView } from "@academorix/api";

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
