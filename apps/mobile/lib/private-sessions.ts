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

/** Change the start or end of the window at `index` (the list keeps its order while typing). */
export function setWindowTime(
  windows: readonly WeeklyWindow[],
  index: number,
  field: "from" | "to",
  value: string,
): WeeklyWindow[] {
  return windows.map((w, j) => (j === index ? { ...w, [field]: value } : w));
}

const toMinutes = (hhmm: string) => {
  const [h = NaN, m = NaN] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const toClock = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/**
 * Add another window to a weekday: an hour from the end of its latest one (the default window
 * for a day with none, or when the day's last window ends too late or isn't a valid time).
 */
export function addWindow(windows: readonly WeeklyWindow[], weekday: number): WeeklyWindow[] {
  const ends = windows.filter((w) => w.weekday === weekday).map((w) => toMinutes(w.to));
  const last = ends.length ? Math.max(...ends) : NaN;
  const next =
    Number.isFinite(last) && last + 60 <= 24 * 60 - 1
      ? { weekday, from: toClock(last), to: toClock(last + 60) }
      : { weekday, ...DEFAULT_WINDOW };
  return [...windows, next].sort((a, b) => a.weekday - b.weekday || a.from.localeCompare(b.from));
}

/** Remove the window at `index`. */
export function removeWindow(windows: readonly WeeklyWindow[], index: number): WeeklyWindow[] {
  return windows.filter((_, j) => j !== index);
}
