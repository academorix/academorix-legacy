/**
 * Wall-clock time in an IANA time zone, without a date library.
 *
 * Sessions are planned in the academy's local time ("Mondays at 17:00") and
 * stored as UTC instants. The conversion has two edge cases every calendar gets
 * wrong at least once:
 *
 * - **Spring forward (gap):** 02:30 does not exist on the night clocks jump.
 *   We resolve like Temporal's `"compatible"` disambiguation — push forward by
 *   the gap (02:30 → 03:30).
 * - **Fall back (overlap):** 01:30 happens twice. We take the earlier instant.
 */
import type { Iso, IsoDate } from "../core/ids";

/** A local wall-clock date-time, `YYYY-MM-DDTHH:mm` (no zone, no seconds). */
export type LocalDateTime = string;

export interface WallTime {
  year: number;
  /** 1–12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const MINUTE = 60_000;
const DAY = 86_400_000;

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export function isLocalDateTime(value: string): value is LocalDateTime {
  const m = LOCAL.exec(value);
  if (!m) return false;
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  const probe = new Date(Date.UTC(y, mo - 1, d, h, mi));
  return (
    probe.getUTCFullYear() === y &&
    probe.getUTCMonth() === mo - 1 &&
    probe.getUTCDate() === d &&
    h < 24 &&
    mi < 60
  );
}

export function parseLocal(value: LocalDateTime): WallTime {
  const m = LOCAL.exec(value);
  if (!m) throw new RangeError(`"${value}" is not a local date-time (YYYY-MM-DDTHH:mm)`);
  return {
    year: Number(m[1]),
    month: Number(m[2]),
    day: Number(m[3]),
    hour: Number(m[4]),
    minute: Number(m[5]),
  };
}

export function formatLocal(w: WallTime): LocalDateTime {
  return `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}`;
}

/**
 * The wall time as if it were UTC — the "floating" frame recurrence rules are
 * expanded in, so 17:00 stays 17:00 across a DST change.
 */
export function wallToFloating(w: WallTime): Date {
  return new Date(Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute));
}

export function floatingToWall(d: Date): WallTime {
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

/** Adds minutes to a local date-time on the wall clock (no zone involved). */
export function addLocalMinutes(value: LocalDateTime, minutes: number): LocalDateTime {
  return formatLocal(
    floatingToWall(new Date(wallToFloating(parseLocal(value)).getTime() + minutes * MINUTE)),
  );
}

/** Whole minutes from `a` to `b` on the wall clock. */
export function localMinutesBetween(a: LocalDateTime, b: LocalDateTime): number {
  return Math.round(
    (wallToFloating(parseLocal(b)).getTime() - wallToFloating(parseLocal(a)).getTime()) / MINUTE,
  );
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** True when `timeZone` is an IANA zone this runtime knows. */
export function isTimeZone(timeZone: string): boolean {
  try {
    partsFormatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** The wall clock in `timeZone` at `instant`. */
export function wallInZone(instant: Date, timeZone: string): WallTime {
  const parts = partsFormatter(timeZone).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
  };
}

/** UTC offset of `timeZone` at `instant`, in minutes (Dubai = +240, New York in winter = −300). */
export function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const wall = wallToFloating(wallInZone(instant, timeZone)).getTime();
  const floored = Math.floor(instant.getTime() / MINUTE) * MINUTE;
  return Math.round((wall - floored) / MINUTE);
}

const sameWall = (a: WallTime, b: WallTime) =>
  a.year === b.year &&
  a.month === b.month &&
  a.day === b.day &&
  a.hour === b.hour &&
  a.minute === b.minute;

/**
 * The instant a wall-clock time happens in `timeZone`. A time inside a
 * spring-forward gap moves forward by the gap; a time inside a fall-back
 * overlap resolves to its first (earlier) occurrence.
 */
export function zonedWallToUtc(wall: WallTime | LocalDateTime, timeZone: string): Date {
  const w = typeof wall === "string" ? parseLocal(wall) : wall;
  const floating = wallToFloating(w).getTime();
  const before = zoneOffsetMinutes(new Date(floating - DAY), timeZone);
  const after = zoneOffsetMinutes(new Date(floating + DAY), timeZone);
  const candidates = [...new Set([before, after])]
    .map((off) => new Date(floating - off * MINUTE))
    .filter((d) => sameWall(wallInZone(d, timeZone), w))
    .sort((a, b) => a.getTime() - b.getTime());
  if (candidates[0]) return candidates[0];
  // In the gap: keep the pre-transition offset, which lands after the jump.
  return new Date(floating - before * MINUTE);
}

export function utcToLocal(instant: Date | Iso, timeZone: string): LocalDateTime {
  return formatLocal(
    wallInZone(typeof instant === "string" ? new Date(instant) : instant, timeZone),
  );
}

/** The academy-local calendar date of an instant. */
export function localDateOf(instant: Date | Iso, timeZone: string): IsoDate {
  return utcToLocal(instant, timeZone).slice(0, 10);
}

/** `HH:mm` of an instant in `timeZone` (24h; UI formats for the viewer's locale). */
export function localTimeOf(instant: Date | Iso, timeZone: string): string {
  return utcToLocal(instant, timeZone).slice(11);
}

/** "17:00–18:30" in the academy's zone — used in conflict messages. */
export function formatRange(start: Iso, end: Iso, timeZone: string): string {
  return `${localTimeOf(start, timeZone)}–${localTimeOf(end, timeZone)}`;
}

/** "Mon 12 Oct 17:00" in the academy's zone. */
export function formatWhen(instant: Iso, timeZone: string): string {
  const d = new Date(instant);
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(d);
  return `${day} ${localTimeOf(instant, timeZone)}`;
}
