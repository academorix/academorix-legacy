import type { PrivateBookingView } from "@academorix/api";
import type { Iso, WeeklyWindow } from "@academorix/domain";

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

/** A day switched on in the first-run availability editor starts with this window. */
export const DEFAULT_WINDOW = { from: "16:00", to: "19:00" } as const;

/**
 * Switch a weekday (ISO 1–7) on or off in a coach's weekly windows: on adds the default window
 * (a day that already has one is left as it is), off removes every window of that day.
 * Kept by day, then start.
 */
export function toggleDay(
  windows: readonly WeeklyWindow[],
  weekday: number,
  on: boolean,
): WeeklyWindow[] {
  const has = windows.some((w) => w.weekday === weekday);
  const next = on
    ? has
      ? [...windows]
      : [...windows, { weekday, ...DEFAULT_WINDOW }]
    : windows.filter((w) => w.weekday !== weekday);
  return next.sort((a, b) => a.weekday - b.weekday || a.from.localeCompare(b.from));
}

/**
 * Change the start or end of a day's first window. shortcut: the first run edits one window per
 * day; a day with more keeps the others as they are (the console edits them all).
 */
export function setDayTime(
  windows: readonly WeeklyWindow[],
  weekday: number,
  field: "from" | "to",
  value: string,
): WeeklyWindow[] {
  const i = windows.findIndex((w) => w.weekday === weekday);
  return windows.map((w, j) => (j === i ? { ...w, [field]: value } : w));
}
