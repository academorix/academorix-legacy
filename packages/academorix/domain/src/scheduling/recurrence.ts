/**
 * Recurring sessions (RFC 5545 RRULE via the `rrule` package), expanded in the
 * academy's wall-clock time so "Mondays 17:00" stays 17:00 across DST.
 *
 * A series is edited three ways — this occurrence, this and following, all —
 * and never rewrites history: an edit only reaches occurrences that start
 * after `now` (attendance already taken stays with the session it was taken in).
 */
import * as rruleNs from "rrule";
import type { Options } from "rrule";

import type { Id, Iso, IsoDate } from "../core/ids";
import type { EventKind } from "./schedule";
import { breakOn, type CalendarBreak, type SeasonCalendar } from "./resources";
import {
  addLocalMinutes,
  floatingToWall,
  formatLocal,
  isLocalDateTime,
  localMinutesBetween,
  parseLocal,
  utcToLocal,
  wallToFloating,
  zonedWallToUtc,
  type LocalDateTime,
} from "./timezone";

// `rrule` ships a UMD main (CommonJS-compatible) and an ESM module. Bundlers (Vite, Rollup, esbuild)
// pick the named exports from the ESM build. Node's ESM loader (Encore backend, Node test runner)
// sees the default export from the CommonJS build. We unwrap both cases.
const rruleLib: typeof rruleNs =
  "RRule" in rruleNs && rruleNs.RRule
    ? rruleNs
    : (rruleNs as unknown as { default: typeof rruleNs }).default;
const { RRule, Weekday } = rruleLib;

const MINUTE = 60_000;
const DAY = 86_400_000;

/** How invitations behave for every occurrence of a series. */
export interface RsvpSettings {
  /** Ask families to confirm; when false everyone on the roster is expected. */
  required: boolean;
  /** Invitations go out this many days before each occurrence. */
  opensDaysBefore: number;
  /** Replies close this many hours before the start (0 = until the start). */
  closesHoursBefore: number;
  /** Chase non-responders automatically this many hours before (null = never). */
  reminderHoursBefore: number | null;
}

export const DEFAULT_RSVP_SETTINGS: RsvpSettings = {
  required: true,
  opensDaysBefore: 7,
  closesHoursBefore: 2,
  reminderHoursBefore: 24,
};

/** A single occurrence's deviation from its series, keyed by its original local start. */
export type OccurrenceException =
  | { kind: "cancelled"; reason: string | null }
  | {
      kind: "moved";
      startLocal: LocalDateTime;
      durationMinutes: number;
      resourceIds?: readonly Id<"resource">[];
      coachStaffIds?: readonly Id<"staff">[];
    };

export interface SessionSeries {
  id: Id<"series">;
  teamId: Id<"team">;
  kind: EventKind;
  title: string;
  /** IANA zone the rule is expanded in (the branch's). */
  timeZone: string;
  /** Local start of the first occurrence (DTSTART). */
  startLocal: LocalDateTime;
  durationMinutes: number;
  /** RRULE body without DTSTART, e.g. `FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261220T235900Z` (UNTIL is local wall time). */
  rrule: string;
  resourceIds: readonly Id<"resource">[];
  coachStaffIds: readonly Id<"staff">[];
  /** Occurrences inside a term break / holiday are skipped rather than warned about. */
  skipBreaks: boolean;
  exceptions: Readonly<Record<LocalDateTime, OccurrenceException>>;
  rsvp: RsvpSettings;
  /** Bumped on every edit (ICS SEQUENCE, optimistic locking). */
  version: number;
}

export type OccurrenceStatus = "scheduled" | "cancelled" | "skipped";

export interface Occurrence {
  seriesId: Id<"series">;
  /** The occurrence's original local start (RECURRENCE-ID) — stable across moves. */
  key: LocalDateTime;
  startLocal: LocalDateTime;
  endLocal: LocalDateTime;
  start: Iso;
  end: Iso;
  status: OccurrenceStatus;
  /** Why it is cancelled / skipped. */
  reason: string | null;
  /** True when this occurrence differs from the rule (moved or cancelled). */
  isException: boolean;
  resourceIds: readonly Id<"resource">[];
  coachStaffIds: readonly Id<"staff">[];
}

// --- rule helpers ------------------------------------------------------------------

export type RecurrenceFrequency = "daily" | "weekly" | "monthly";
export type WeekdayCode = "MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU";
export const WEEKDAY_CODES: readonly WeekdayCode[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

export interface RecurrenceDraft {
  frequency: RecurrenceFrequency;
  /** Every N days / weeks / months (1 = every). */
  interval: number;
  /** Weekly: the days it runs. */
  weekdays: readonly WeekdayCode[];
  /** Ends after this local date (inclusive) … */
  until: IsoDate | null;
  /** … or after this many occurrences. Neither = until the season ends. */
  count: number | null;
}

const FREQ: Record<RecurrenceFrequency, number> = {
  daily: RRule.DAILY,
  weekly: RRule.WEEKLY,
  monthly: RRule.MONTHLY,
};

const stripPrefix = (s: string) =>
  s
    .split("\n")
    .filter((l) => !l.startsWith("DTSTART"))
    .join(";")
    .replace(/^RRULE:/, "");

function toRuleString(o: Partial<Options>): string {
  const { dtstart: _d, tzid: _t, ...rest } = o;
  return stripPrefix(RRule.optionsToString(rest));
}

/** `{ weekly, [MO, WE], until 2026-12-20 }` → `FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261220T235900Z`. */
export function buildRRule(d: RecurrenceDraft): string {
  const o: Partial<Options> = { freq: FREQ[d.frequency], interval: Math.max(1, d.interval) };
  if (d.frequency === "weekly" && d.weekdays.length)
    o.byweekday = d.weekdays.map((w) => WEEKDAY_CODES.indexOf(w));
  if (d.count !== null) o.count = d.count;
  else if (d.until)
    o.until = wallToFloating({ ...parseLocal(`${d.until}T00:00`), hour: 23, minute: 59 });
  if (o.interval === 1) delete o.interval;
  return toRuleString(o);
}

function parseRule(rrule: string): Partial<Options> {
  return RRule.parseString(stripPrefix(rrule));
}

const weekdayNumber = (w: unknown): number =>
  w instanceof Weekday
    ? w.weekday
    : typeof w === "number"
      ? w
      : WEEKDAY_CODES.indexOf(w as WeekdayCode);

function weekdaysOf(o: Partial<Options>): number[] {
  const b = o.byweekday;
  if (b === undefined || b === null) return [];
  return (Array.isArray(b) ? b : [b]).map(weekdayNumber);
}

/** Why a rule can't be used, or null. Rules must end (UNTIL / COUNT) or be bounded by a season. */
export function validateRecurrence(
  rrule: string,
  opts: { requireEnd?: boolean; maxCount?: number } = {},
): string | null {
  let o: Partial<Options>;
  try {
    o = parseRule(rrule);
  } catch {
    return "That repeat rule can't be read";
  }
  if (o.freq === undefined) return "A repeat rule needs a frequency";
  if (![RRule.DAILY, RRule.WEEKLY, RRule.MONTHLY].includes(o.freq))
    return "Sessions repeat daily, weekly or monthly";
  if (
    o.interval !== undefined &&
    (!Number.isInteger(o.interval) || o.interval < 1 || o.interval > 52)
  )
    return "Repeat every 1 to 52";
  const max = opts.maxCount ?? 260;
  if (o.count !== undefined && o.count !== null && (o.count < 1 || o.count > max))
    return `A series has 1 to ${max} sessions`;
  if (opts.requireEnd && !o.count && !o.until) return "Pick an end date or a number of sessions";
  if (o.freq === RRule.WEEKLY && weekdaysOf(o).some((n) => n < 0 || n > 6))
    return "Unknown weekday";
  return null;
}

/** Why a series draft is invalid, or null. */
export function validateSeries(
  s: Pick<SessionSeries, "title" | "startLocal" | "durationMinutes" | "rrule" | "timeZone">,
): string | null {
  if (!s.title.trim()) return "A session needs a title";
  if (!isLocalDateTime(s.startLocal)) return "Pick a start date and time";
  if (!Number.isInteger(s.durationMinutes) || s.durationMinutes < 5)
    return "Sessions last at least 5 minutes";
  if (s.durationMinutes > 12 * 60) return "Sessions last at most 12 hours";
  return validateRecurrence(s.rrule);
}

/**
 * "Every week on Monday, Wednesday until 20 Dec 2026" — for list rows and the
 * mobile schedule. `null` for a one-off.
 */
export function describeRecurrence(rrule: string | null | undefined): string | null {
  if (!rrule) return null;
  try {
    const text = new RRule(parseRule(rrule)).toText();
    return text.charAt(0).toUpperCase() + text.slice(1);
  } catch {
    return null;
  }
}

/** A compact label: "Weekly · Mon, Wed" / "Every 2 weeks · Sat" / "Daily". */
export function shortRecurrenceLabel(rrule: string | null | undefined): string | null {
  if (!rrule) return null;
  let o: Partial<Options>;
  try {
    o = parseRule(rrule);
  } catch {
    return null;
  }
  const n = o.interval ?? 1;
  const unit = o.freq === RRule.DAILY ? "day" : o.freq === RRule.MONTHLY ? "month" : "week";
  const head =
    n === 1
      ? unit === "day"
        ? "Daily"
        : unit === "week"
          ? "Weekly"
          : "Monthly"
      : `Every ${n} ${unit}s`;
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const days = weekdaysOf(o)
    .sort((a, b) => a - b)
    .map((d) => names[d]);
  return days.length ? `${head} · ${days.join(", ")}` : head;
}

// --- expansion ---------------------------------------------------------------------

function ruleFor(series: Pick<SessionSeries, "rrule" | "startLocal">): InstanceType<typeof RRule> {
  return new RRule({
    ...parseRule(series.rrule),
    dtstart: wallToFloating(parseLocal(series.startLocal)),
  });
}

export interface ExpandOptions {
  /** Only occurrences overlapping [from, to). */
  from: Iso;
  to: Iso;
  /** Term breaks, holidays and the season's bounds. */
  calendar?: Pick<SeasonCalendar, "startsOn" | "endsOn" | "breaks" | "name"> | null;
  /** Include skipped / cancelled occurrences (default true). */
  includeInactive?: boolean;
}

/** Every original occurrence key of a series inside a wall-clock window. */
function keysBetween(series: SessionSeries, fromLocal: Date, toLocal: Date): LocalDateTime[] {
  return ruleFor(series)
    .between(fromLocal, toLocal, true)
    .map((d: Date) => formatLocal(floatingToWall(d)));
}

/**
 * Expands a series into concrete occurrences (UTC instants) overlapping the
 * range, applying exceptions, the season's bounds and its breaks.
 */
export function expandSeries(series: SessionSeries, opts: ExpandOptions): Occurrence[] {
  const tz = series.timeZone;
  const from = new Date(opts.from);
  const to = new Date(opts.to);
  // The window in wall time, padded: a moved exception may land outside its original day.
  const pad = DAY * 2 + series.durationMinutes * MINUTE;
  const fromLocal = new Date(wallToFloating(parseLocal(utcToLocal(from, tz))).getTime() - pad);
  const toLocal = new Date(wallToFloating(parseLocal(utcToLocal(to, tz))).getTime() + pad);
  const cal = opts.calendar ?? null;
  const out: Occurrence[] = [];

  const keys = new Set(keysBetween(series, fromLocal, toLocal));
  // A moved occurrence whose original slot is outside the window may still land inside it.
  for (const [k, ex] of Object.entries(series.exceptions))
    if (
      ex.kind === "moved" &&
      !keys.has(k) &&
      keysBetween(series, wallToFloating(parseLocal(k)), wallToFloating(parseLocal(k))).length
    )
      keys.add(k);

  for (const key of [...keys].sort()) {
    const ex = series.exceptions[key];
    const moved = ex?.kind === "moved" ? ex : null;
    const startLocal = moved ? moved.startLocal : key;
    const duration = moved ? moved.durationMinutes : series.durationMinutes;
    const endLocal = addLocalMinutes(startLocal, duration);
    const start = zonedWallToUtc(startLocal, tz);
    // Duration is elapsed time: a 90-minute session across a DST jump still lasts 90 minutes.
    const end = new Date(start.getTime() + duration * MINUTE);
    if (!(start < to && end > from)) continue;

    let status: OccurrenceStatus = "scheduled";
    let reason: string | null = null;
    const date = startLocal.slice(0, 10);
    if (ex?.kind === "cancelled") {
      status = "cancelled";
      reason = ex.reason;
    } else if (cal && (date < cal.startsOn || date > cal.endsOn)) {
      status = "skipped";
      reason = `Outside ${cal.name}`;
    } else if (cal && series.skipBreaks && !moved) {
      const b = breakOn(date, cal.breaks);
      if (b) {
        status = "skipped";
        reason = b.name;
      }
    }
    if (status !== "scheduled" && opts.includeInactive === false) continue;
    out.push({
      seriesId: series.id,
      key,
      startLocal,
      endLocal,
      start: start.toISOString(),
      end: end.toISOString(),
      status,
      reason,
      isException: Boolean(ex),
      resourceIds: moved?.resourceIds ?? series.resourceIds,
      coachStaffIds: moved?.coachStaffIds ?? series.coachStaffIds,
    });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** True when `key` is an original occurrence of the series. */
export function isOccurrenceKey(series: SessionSeries, key: LocalDateTime): boolean {
  if (!isLocalDateTime(key)) return false;
  const at = wallToFloating(parseLocal(key));
  return keysBetween(series, at, at).length === 1;
}

/** The series' first occurrence key at or after `instant`, or null when it has ended. */
export function firstKeyFrom(series: SessionSeries, instant: Date): LocalDateTime | null {
  const local = wallToFloating(parseLocal(utcToLocal(instant, series.timeZone)));
  const next = ruleFor(series).after(local, true);
  return next ? formatLocal(floatingToWall(next)) : null;
}

/** Holidays / breaks an occurrence list runs into (for the create flow's review step). */
export function occurrencesInBreaks(
  occurrences: readonly Pick<Occurrence, "startLocal" | "status">[],
  breaks: readonly CalendarBreak[],
): { startLocal: LocalDateTime; breakName: string; closed: boolean }[] {
  return occurrences
    .filter((o) => o.status === "scheduled")
    .flatMap((o) => {
      const b = breakOn(o.startLocal.slice(0, 10), breaks);
      return b ? [{ startLocal: o.startLocal, breakName: b.name, closed: b.closed }] : [];
    });
}

// --- edits -------------------------------------------------------------------------

export type EditScope = "this" | "following" | "all";

export interface OccurrenceChange {
  /** New local start for the edited occurrence. */
  startLocal?: LocalDateTime;
  durationMinutes?: number;
  resourceIds?: readonly Id<"resource">[];
  coachStaffIds?: readonly Id<"staff">[];
  title?: string;
  /** Cancel instead of move. */
  cancel?: { reason: string | null };
}

export type SeriesEditResult =
  | {
      ok: true;
      /** The edited series (for `following`, it now ends before the edited occurrence). */
      updated: SessionSeries;
      /** For `following`: the new series from the edited occurrence on. */
      created: SessionSeries | null;
      /** The scope actually applied (an `all` edit of a series with history becomes `following`). */
      appliedScope: EditScope;
    }
  | { ok: false; reason: string };

function shiftRule(
  rrule: string,
  minutes: number,
  fromLocal: LocalDateTime,
  splitCount?: number,
): string | null {
  const o = parseRule(rrule);
  // Weekdays move by the number of midnights the start crosses (17:00 + 8h → next day).
  const days =
    localMinutesBetween(
      fromLocal.slice(0, 10) + "T00:00",
      addLocalMinutes(fromLocal, minutes).slice(0, 10) + "T00:00",
    ) /
    (24 * 60);
  if (days !== 0) {
    if (o.bymonthday !== undefined && o.bymonthday !== null) return null;
    const wds = weekdaysOf(o);
    if (wds.length) o.byweekday = wds.map((w) => (((w + days) % 7) + 7) % 7);
  }
  if (o.until) o.until = new Date(o.until.getTime() + minutes * MINUTE);
  if (splitCount !== undefined) o.count = splitCount;
  return toRuleString(o);
}

function shiftExceptions(
  exceptions: SessionSeries["exceptions"],
  minutes: number,
  keep: (key: LocalDateTime) => boolean,
): Record<LocalDateTime, OccurrenceException> {
  const out: Record<LocalDateTime, OccurrenceException> = {};
  for (const [k, v] of Object.entries(exceptions))
    if (keep(k)) out[minutes ? addLocalMinutes(k, minutes) : k] = v;
  return out;
}

/**
 * Applies an edit to one occurrence (`key`) with the chosen scope.
 *
 * - `this` records an exception (moved / cancelled) for that occurrence only.
 * - `following` ends the series before `key` and starts a new one (`newSeriesId`)
 *   from `key` with the change applied; exceptions after `key` move with it.
 * - `all` changes the rule itself — but occurrences before `now` are history,
 *   so an `all` edit of a series that already started is applied as
 *   `following` from the first upcoming occurrence.
 */
export function applySeriesEdit(
  series: SessionSeries,
  key: LocalDateTime,
  scope: EditScope,
  change: OccurrenceChange,
  opts: { now: Date; newSeriesId: Id<"series"> },
): SeriesEditResult {
  if (!isOccurrenceKey(series, key))
    return { ok: false, reason: "That session isn't part of this series" };
  const tz = series.timeZone;
  const occStart = zonedWallToUtc(
    series.exceptions[key]?.kind === "moved"
      ? (series.exceptions[key] as { startLocal: string }).startLocal
      : key,
    tz,
  );
  if (occStart <= opts.now)
    return { ok: false, reason: "This session has already started — past sessions aren't changed" };
  if (change.startLocal && !isLocalDateTime(change.startLocal))
    return { ok: false, reason: "Pick a valid start" };
  if (change.startLocal && zonedWallToUtc(change.startLocal, tz) <= opts.now)
    return { ok: false, reason: "Sessions can't be moved into the past" };
  if (
    change.durationMinutes !== undefined &&
    (change.durationMinutes < 5 || change.durationMinutes > 720)
  )
    return { ok: false, reason: "Sessions last between 5 minutes and 12 hours" };

  const bump = (s: SessionSeries): SessionSeries => ({ ...s, version: s.version + 1 });

  if (scope === "this") {
    const current = series.exceptions[key];
    let ex: OccurrenceException;
    if (change.cancel) ex = { kind: "cancelled", reason: change.cancel.reason };
    else {
      const base =
        current?.kind === "moved"
          ? current
          : { startLocal: key, durationMinutes: series.durationMinutes };
      ex = {
        kind: "moved",
        startLocal: change.startLocal ?? base.startLocal,
        durationMinutes: change.durationMinutes ?? base.durationMinutes,
        ...(change.resourceIds || (current?.kind === "moved" && current.resourceIds)
          ? {
              resourceIds:
                change.resourceIds ??
                (current as { resourceIds?: readonly Id<"resource">[] }).resourceIds!,
            }
          : {}),
        ...(change.coachStaffIds || (current?.kind === "moved" && current.coachStaffIds)
          ? {
              coachStaffIds:
                change.coachStaffIds ??
                (current as { coachStaffIds?: readonly Id<"staff">[] }).coachStaffIds!,
            }
          : {}),
      };
    }
    return {
      ok: true,
      updated: bump({ ...series, exceptions: { ...series.exceptions, [key]: ex } }),
      created: null,
      appliedScope: "this",
    };
  }

  // Scope all → following when history exists.
  let effectiveKey = key;
  let effectiveScope: EditScope = scope;
  if (scope === "all") {
    const first = zonedWallToUtc(series.startLocal, tz);
    if (first <= opts.now) {
      const next = firstKeyFrom(series, opts.now);
      if (!next) return { ok: false, reason: "This series has ended" };
      effectiveKey = next;
      effectiveScope = "following";
    } else {
      effectiveKey = series.startLocal;
    }
  }

  const delta = change.startLocal ? localMinutesBetween(key, change.startLocal) : 0;
  const duration = change.durationMinutes ?? series.durationMinutes;
  const patch = {
    durationMinutes: duration,
    ...(change.title !== undefined ? { title: change.title } : {}),
    ...(change.resourceIds ? { resourceIds: change.resourceIds } : {}),
    ...(change.coachStaffIds ? { coachStaffIds: change.coachStaffIds } : {}),
  };

  if (change.cancel) {
    // Cancelling "following"/"all" ends the series before the occurrence.
    const ended = endSeriesBefore(series, effectiveKey);
    if (!ended) return { ok: false, reason: "Nothing to cancel" };
    return { ok: true, updated: bump(ended), created: null, appliedScope: effectiveScope };
  }

  if (effectiveScope === "all" || effectiveKey === series.startLocal) {
    const rrule = shiftRule(series.rrule, delta, key);
    if (rrule === null)
      return {
        ok: false,
        reason: "Monthly-by-date series can only move within the day — edit this one instead",
      };
    return {
      ok: true,
      updated: bump({
        ...series,
        ...patch,
        startLocal: addLocalMinutes(series.startLocal, delta),
        rrule,
        exceptions: shiftExceptions(series.exceptions, delta, () => true),
      }),
      created: null,
      appliedScope: effectiveScope,
    };
  }

  // following: split at effectiveKey.
  const o = parseRule(series.rrule);
  let remaining: number | undefined;
  if (o.count) {
    const all = ruleFor(series).all();
    const idx = all.findIndex((d: Date) => formatLocal(floatingToWall(d)) === effectiveKey);
    remaining = Math.max(1, o.count - idx);
  }
  const head = endSeriesBefore(series, effectiveKey);
  if (!head) return { ok: false, reason: "Nothing to change" };
  const tailRule = shiftRule(series.rrule, delta, key, remaining);
  if (tailRule === null)
    return {
      ok: false,
      reason: "Monthly-by-date series can only move within the day — edit this one instead",
    };
  const tail: SessionSeries = {
    ...series,
    ...patch,
    id: opts.newSeriesId,
    startLocal: addLocalMinutes(effectiveKey, delta),
    rrule: tailRule,
    exceptions: shiftExceptions(series.exceptions, delta, (k) => k >= effectiveKey),
    version: 1,
  };
  return { ok: true, updated: bump(head), created: tail, appliedScope: "following" };
}

/** The series cut to end just before `key` (null when `key` is its first occurrence). */
export function endSeriesBefore(series: SessionSeries, key: LocalDateTime): SessionSeries | null {
  if (key <= series.startLocal) return null;
  const o = parseRule(series.rrule);
  if (o.count) {
    const all = ruleFor(series).all();
    const idx = all.findIndex((d: Date) => formatLocal(floatingToWall(d)) === key);
    if (idx <= 0) return null;
    o.count = idx;
  } else {
    delete o.count;
    o.until = new Date(wallToFloating(parseLocal(key)).getTime() - MINUTE);
  }
  const exceptions: Record<LocalDateTime, OccurrenceException> = {};
  for (const [k, v] of Object.entries(series.exceptions)) if (k < key) exceptions[k] = v;
  return { ...series, rrule: toRuleString(o), exceptions };
}

/** The last local date a rule runs to (UNTIL), or null when it's open-ended / COUNT-bounded. */
export function recurrenceUntil(rrule: string): IsoDate | null {
  const o = parseRule(rrule);
  return o.until ? formatLocal(floatingToWall(o.until)).slice(0, 10) : null;
}
