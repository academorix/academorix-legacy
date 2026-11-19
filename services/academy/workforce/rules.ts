import { InvalidInputError, parseIsoDate, parseIsoDateTime } from "@academorix/domain";

/*
 * workforce's shared pure rules (no I/O, no Encore). Workers of the other areas import these and
 * write their own in `rules-<area>.ts`. Exported signatures (keep this block current):
 *
 *   type TimeWindow = { start: Date | number; end: Date | number }       half-open [start, end)
 *   type MinuteWindow = { from: number; to: number }                      minutes of a day, 0..1440
 *   type GeoPoint = { lat: number; lng: number }
 *
 *   windowsOverlap(a: TimeWindow, b: TimeWindow): boolean       true when the two instants-windows share time
 *   haversineMeters(a: GeoPoint, b: GeoPoint): number           great-circle distance in metres (not rounded)
 *   minutesOfDay(at: Date, timeZone?: string): number           minute of the day (0..1439) in the zone (default UTC)
 *   containsWindow(outer: MinuteWindow, inner: MinuteWindow): boolean   inner lies fully inside outer
 *   countDays(fromDate: string, toDate: string): number         calendar days, both ends included (YYYY-MM-DD)
 *   weekdayOf(date: string): number                             0 (Sunday) to 6 for a YYYY-MM-DD date
 *   dateRangesOverlap(a: DateRange, b: DateRange): boolean      inclusive YYYY-MM-DD ranges share a day
 *   datesBetween(fromDate: string, toDate: string): string[]    every date, both ends included (max 366)
 *   parseShiftWindow(startsAt: unknown, endsAt: unknown): { startsAt: Date; endsAt: Date }
 *   cleanNote(v: unknown, field: string, max?: number): string | null   trimmed text or null
 *
 * Plus the closed lists and types of every area: SHIFT_STATUSES, ASSIGNMENT_STATUSES,
 * SWAP_KINDS, SWAP_STATES, AVAILABILITY_KINDS, LEAVE_KINDS, LEAVE_STATES, CLOCK_KINDS,
 * CLOCK_METHODS, CLOCK_FLAGS.
 */

// The closed words are written out as explicit unions: Encore's parser refuses a `(typeof LIST)[number]`
// type once an endpoint's request or response type reaches it (precedent: 31ae6cbd1a). Each list is checked
// against its union at the type level below, so a word added to one and not the other fails the typecheck.

export type ShiftStatus = "open" | "assigned" | "cancelled";
export const SHIFT_STATUSES = [
  "open",
  "assigned",
  "cancelled",
] as const satisfies readonly ShiftStatus[];

export type AssignmentStatus = "assigned" | "confirmed" | "released";
export const ASSIGNMENT_STATUSES = [
  "assigned",
  "confirmed",
  "released",
] as const satisfies readonly AssignmentStatus[];

export type SwapKind = "swap" | "cover";
export const SWAP_KINDS = ["swap", "cover"] as const satisfies readonly SwapKind[];

export type SwapState =
  | "asked"
  | "accepted"
  | "approved"
  | "declined"
  | "cancelled"
  | "rejected"
  | "expired";
export const SWAP_STATES = [
  "asked",
  "accepted",
  "approved",
  "declined",
  "cancelled",
  "rejected",
  "expired",
] as const satisfies readonly SwapState[];

export type AvailabilityKind = "weekly" | "date";
export const AVAILABILITY_KINDS = ["weekly", "date"] as const satisfies readonly AvailabilityKind[];

export type LeaveKind = "annual" | "sick" | "unpaid" | "other";
export const LEAVE_KINDS = [
  "annual",
  "sick",
  "unpaid",
  "other",
] as const satisfies readonly LeaveKind[];

export type LeaveState = "requested" | "approved" | "declined" | "cancelled";
export const LEAVE_STATES = [
  "requested",
  "approved",
  "declined",
  "cancelled",
] as const satisfies readonly LeaveState[];

export type ClockKind = "in" | "out";
export const CLOCK_KINDS = ["in", "out"] as const satisfies readonly ClockKind[];

export type ClockMethod = "own_phone" | "manager";
export const CLOCK_METHODS = ["own_phone", "manager"] as const satisfies readonly ClockMethod[];

/** The words a clock event's `flags` may hold. */
export type ClockFlag =
  | "off_site"
  | "remote"
  | "offline"
  | "late"
  | "early"
  | "no_shift"
  | "no_venue_pin"
  | "manual";
export const CLOCK_FLAGS = [
  "off_site",
  "remote",
  "offline",
  "late",
  "early",
  "no_shift",
  "no_venue_pin",
  "manual",
] as const satisfies readonly ClockFlag[];

/** `true` when the list holds every member of the union (not exported: no endpoint type reaches it). */
type Complete<U, L extends readonly unknown[]> = [Exclude<U, L[number]>] extends [never]
  ? true
  : false;
const listsAreComplete: [
  Complete<ShiftStatus, typeof SHIFT_STATUSES>,
  Complete<AssignmentStatus, typeof ASSIGNMENT_STATUSES>,
  Complete<SwapKind, typeof SWAP_KINDS>,
  Complete<SwapState, typeof SWAP_STATES>,
  Complete<AvailabilityKind, typeof AVAILABILITY_KINDS>,
  Complete<LeaveKind, typeof LEAVE_KINDS>,
  Complete<LeaveState, typeof LEAVE_STATES>,
  Complete<ClockKind, typeof CLOCK_KINDS>,
  Complete<ClockMethod, typeof CLOCK_METHODS>,
  Complete<ClockFlag, typeof CLOCK_FLAGS>,
] = [true, true, true, true, true, true, true, true, true, true];
void listsAreComplete;

/** A role on a shift: 1 to 60 characters. */
export const ROLE_MAX = 60;
/** A note on a shift, swap, availability window or leave request. */
export const NOTE_MAX = 500;
/** The longest shift: a day. */
export const SHIFT_MAX_HOURS = 24;

export interface TimeWindow {
  start: Date | number;
  end: Date | number;
}

export interface MinuteWindow {
  from: number;
  to: number;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface DateRange {
  from: string;
  to: string;
}

const ms = (v: Date | number): number => (typeof v === "number" ? v : v.getTime());

/** Two half-open windows [start, end) share time; touching ends (one ends as the next starts) do not. */
export function windowsOverlap(a: TimeWindow, b: TimeWindow): boolean {
  return ms(a.start) < ms(b.end) && ms(b.start) < ms(a.end);
}

const EARTH_RADIUS_M = 6_371_008.8;
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** Great-circle distance between two points, in metres (haversine; not rounded). */
export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The minute of the day (0..1439) of an instant in an IANA time zone (default UTC). */
export function minutesOfDay(at: Date, timeZone = "UTC"): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (t: string): number => Number(parts.find((p) => p.type === t)?.value ?? "0");
  return (get("hour") % 24) * 60 + get("minute");
}

/** `inner` lies fully inside `outer` (minute windows of one day; ends may touch). */
export function containsWindow(outer: MinuteWindow, inner: MinuteWindow): boolean {
  return outer.from <= inner.from && inner.to <= outer.to;
}

const DAY_MS = 86_400_000;
const dayNumber = (date: string): number => Date.parse(`${parseIsoDate(date)}T00:00:00Z`) / DAY_MS;

/** Calendar days from `fromDate` to `toDate`, both included. A `toDate` before `fromDate` is refused. */
export function countDays(fromDate: string, toDate: string): number {
  const n = dayNumber(toDate) - dayNumber(fromDate);
  if (n < 0) throw new InvalidInputError("the end date must not be before the start date");
  return n + 1;
}

/** 0 (Sunday) to 6 for a YYYY-MM-DD date. */
export function weekdayOf(date: string): number {
  return new Date(`${parseIsoDate(date)}T00:00:00Z`).getUTCDay();
}

/** Two inclusive date ranges share at least one day. */
export function dateRangesOverlap(a: DateRange, b: DateRange): boolean {
  return a.from <= b.to && b.from <= a.to;
}

/** Every date from `fromDate` to `toDate`, both included (at most 366). */
export function datesBetween(fromDate: string, toDate: string): string[] {
  const n = countDays(fromDate, toDate);
  if (n > 366) throw new InvalidInputError("a range is at most 366 days");
  const start = dayNumber(fromDate);
  return Array.from({ length: n }, (_, i) =>
    new Date((start + i) * DAY_MS).toISOString().slice(0, 10),
  );
}

/** A shift's two instants: ISO date-times, the end after the start, at most a day long. */
export function parseShiftWindow(
  startsAt: unknown,
  endsAt: unknown,
): { startsAt: Date; endsAt: Date } {
  const s = new Date(parseIsoDateTime(startsAt, "startsAt"));
  const e = new Date(parseIsoDateTime(endsAt, "endsAt"));
  if (e.getTime() <= s.getTime()) throw new InvalidInputError("endsAt must be after startsAt");
  if (e.getTime() - s.getTime() > SHIFT_MAX_HOURS * 3_600_000)
    throw new InvalidInputError(`a shift is at most ${SHIFT_MAX_HOURS} hours long`);
  return { startsAt: s, endsAt: e };
}

/** Trimmed text of at most `max` characters, or null when absent or blank. */
export function cleanNote(v: unknown, field: string, max = NOTE_MAX): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") throw new InvalidInputError(`${field} must be text`);
  const t = v.trim();
  if (!t) return null;
  if (t.length > max) throw new InvalidInputError(`${field} is at most ${max} characters`);
  return t;
}
