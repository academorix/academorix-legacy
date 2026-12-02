import { InvalidInputError, localDateOf, parseIsoDate } from "@academorix/domain";

import type {
  WorkforceDutyWire,
  WorkforceTimesheetEntryWire,
  WorkforceTimesheetFlag,
  WorkforceTimesheetWire,
} from "../../../../../../platform/service-kit/contracts/workforce";
import { countDays } from "./rules.function";

/*
 * The timesheet and on-duty rules (ACA-1339, the workforce contract): pure, no I/O. The clock is
 * append-only, so a timesheet is never stored: it is paired from the events each time it is read.
 *
 * Exported signatures (keep this block current):
 *
 *   TIMESHEET_MAX_DAYS = 62                       the longest range one read covers
 *   DUTY_MARGIN_MAX = 240                         the widest on-duty margin, in minutes
 *   OPEN_GRACE_MS                                 an in stays `in_progress` this long after its shift ends
 *   OPEN_NO_SHIFT_MS                              an in with no shift stays `in_progress` this long
 *   interface SheetEvent { id; staffId; shiftId; kind; method; at; atVenue; flags }
 *   interface SheetShift { id; startsAt; endsAt; offSite; remoteAllowed }
 *   interface SheetAssignment { staffId; shiftId }
 *   checkRange(from: unknown, to: unknown): { from: string; to: string }
 *   readWindow(from: string, to: string): { start: Date; end: Date }
 *   pairEntries(events, shifts, timeZone, now): WorkforceTimesheetEntryWire[]   one person's events
 *   buildTimesheets(input): WorkforceTimesheetWire[]                            every person, one range
 *   checkMargin(v: unknown, field: string): number
 *   dutiesAt(duties, at: Date, before: number, after: number, venueId?): WorkforceDutyWire[]
 *   isClockedIn(lastKind: string | null): boolean
 */

export const TIMESHEET_MAX_DAYS = 62;
export const DUTY_MARGIN_MAX = 240;
/** An in whose shift ended less than this long ago is still `in_progress`, not `missing_out`. */
export const OPEN_GRACE_MS = 2 * 3_600_000;
/** An in with no shift is `in_progress` for this long, then `missing_out`. */
export const OPEN_NO_SHIFT_MS = 16 * 3_600_000;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

export interface SheetEvent {
  id: string;
  staffId: string;
  shiftId: string | null;
  kind: string;
  method: string;
  at: Date;
  atVenue: boolean | null;
  flags: readonly string[];
}

export interface SheetShift {
  id: string;
  startsAt: Date;
  endsAt: Date;
  offSite: boolean;
  remoteAllowed: boolean;
}

export interface SheetAssignment {
  staffId: string;
  shiftId: string;
}

/** Flags that only describe an entry; any other flag makes it an exception someone should look at. */
const QUIET: ReadonlySet<WorkforceTimesheetFlag> = new Set([
  "late",
  "early",
  "offline",
  "off_site",
  "remote",
]);
/** Clock-event flags that carry straight over to the entry. */
const CARRIED: ReadonlySet<string> = new Set([
  "late",
  "early",
  "offline",
  "off_site",
  "remote",
  "no_shift",
  "manual",
]);
/** The order flags are listed in (stable output). */
const ORDER: readonly WorkforceTimesheetFlag[] = [
  "missing_in",
  "missing_out",
  "in_progress",
  "no_clock",
  "manual",
  "not_at_venue",
  "no_shift",
  "late",
  "early",
  "offline",
  "off_site",
  "remote",
  "overtime",
];

/** Two inclusive local dates, `to` not before `from`, at most TIMESHEET_MAX_DAYS days. */
export function checkRange(from: unknown, to: unknown): { from: string; to: string } {
  const f = parseIsoDate(from, "from");
  const t = parseIsoDate(to, "to");
  const n = countDays(f, t);
  if (n > TIMESHEET_MAX_DAYS)
    throw new InvalidInputError(`a timesheet covers at most ${TIMESHEET_MAX_DAYS} days`);
  return { from: f, to: t };
}

/**
 * The instants to read clock events and shifts in for a local-date range in any time zone: two days
 * either side, so a stretch that crosses the range's edge still finds its other half. Entries are kept
 * by their local date afterwards.
 */
export function readWindow(from: string, to: string): { start: Date; end: Date } {
  return {
    start: new Date(Date.parse(`${from}T00:00:00Z`) - 2 * DAY_MS),
    end: new Date(Date.parse(`${to}T00:00:00Z`) + 3 * DAY_MS),
  };
}

const minutesBetween = (a: Date, b: Date): number =>
  Math.max(0, Math.floor((b.getTime() - a.getTime()) / MINUTE_MS));
const shiftMinutes = (s: SheetShift): number => minutesBetween(s.startsAt, s.endsAt);

function ordered(flags: Iterable<WorkforceTimesheetFlag>): WorkforceTimesheetFlag[] {
  const set = new Set(flags);
  return ORDER.filter((f) => set.has(f));
}

function eventFlags(e: SheetEvent): WorkforceTimesheetFlag[] {
  const out: WorkforceTimesheetFlag[] = [];
  for (const f of e.flags) if (CARRIED.has(f)) out.push(f as WorkforceTimesheetFlag);
  if (e.method === "manager") out.push("manual");
  if (e.atVenue === false) out.push("not_at_venue");
  return out;
}

/**
 * One person's events (any order) paired into entries, oldest first. An `in` waits for the next `out`;
 * a second `in` before it closes the first as `missing_out`; an `out` with nothing open is `missing_in`.
 * An unclosed `in` is `in_progress` while its shift (or OPEN_NO_SHIFT_MS with none) has not run out.
 */
export function pairEntries(
  events: readonly SheetEvent[],
  shifts: ReadonlyMap<string, SheetShift>,
  timeZone: string,
  now: Date,
): WorkforceTimesheetEntryWire[] {
  const sorted = [...events].sort(
    (a, b) => a.at.getTime() - b.at.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const entries: WorkforceTimesheetEntryWire[] = [];
  let open: SheetEvent | null = null;

  const entry = (
    inE: SheetEvent | null,
    outE: SheetEvent | null,
    extra: WorkforceTimesheetFlag[],
  ): void => {
    const shiftId = inE?.shiftId ?? outE?.shiftId ?? null;
    const shift = shiftId ? (shifts.get(shiftId) ?? null) : null;
    const worked = inE && outE ? minutesBetween(inE.at, outE.at) : 0;
    const scheduled = shift ? shiftMinutes(shift) : null;
    const flags: WorkforceTimesheetFlag[] = [...extra];
    if (inE) flags.push(...eventFlags(inE));
    if (outE) flags.push(...eventFlags(outE));
    if (!shiftId) flags.push("no_shift");
    if (scheduled !== null && worked > scheduled) flags.push("overtime");
    const anchor = (inE ?? outE)!.at;
    entries.push({
      date: localDateOf(anchor, timeZone),
      shiftId,
      inEventId: inE?.id ?? null,
      outEventId: outE?.id ?? null,
      inAt: inE ? inE.at.toISOString() : null,
      outAt: outE ? outE.at.toISOString() : null,
      workedMinutes: worked,
      scheduledMinutes: scheduled,
      flags: ordered(flags),
    });
  };

  for (const e of sorted) {
    if (e.kind === "in") {
      if (open) entry(open, null, ["missing_out"]);
      open = e;
    } else if (e.kind === "out") {
      if (open) entry(open, e, []);
      else entry(null, e, ["missing_in"]);
      open = null;
    }
  }
  if (open) {
    const shift = open.shiftId ? (shifts.get(open.shiftId) ?? null) : null;
    const until = shift
      ? shift.endsAt.getTime() + OPEN_GRACE_MS
      : open.at.getTime() + OPEN_NO_SHIFT_MS;
    entry(open, null, [now.getTime() < until ? "in_progress" : "missing_out"]);
  }
  return entries;
}

export interface BuildTimesheetsInput {
  from: string;
  to: string;
  timeZone: string;
  now: Date;
  /** Every clock event read for the range (any person, any order). */
  events: readonly SheetEvent[];
  /** The shifts the events and assignments name. */
  shifts: ReadonlyMap<string, SheetShift>;
  /** Live assignments in the range: a shift that ended with no clock event becomes a `no_clock` entry. */
  assignments: readonly SheetAssignment[];
  /** Only these people; null = everyone with an entry. */
  staffIds: ReadonlySet<string> | null;
}

/** When an entry starts, for ordering: its in, else its out, else its shift's start (ISO). */
function startOf(e: WorkforceTimesheetEntryWire, shifts: ReadonlyMap<string, SheetShift>): string {
  return (
    e.inAt ??
    e.outAt ??
    (e.shiftId ? shifts.get(e.shiftId)?.startsAt.toISOString() : undefined) ??
    e.date
  );
}

/** Every person's timesheet for the range (people sorted by id, entries oldest first). */
export function buildTimesheets(input: BuildTimesheetsInput): WorkforceTimesheetWire[] {
  const { from, to, timeZone, now } = input;
  const wanted = (id: string): boolean => input.staffIds === null || input.staffIds.has(id);
  const byStaff = new Map<string, SheetEvent[]>();
  for (const e of input.events) {
    if (!wanted(e.staffId)) continue;
    const list = byStaff.get(e.staffId) ?? [];
    list.push(e);
    byStaff.set(e.staffId, list);
  }
  const people = new Set<string>(byStaff.keys());
  for (const a of input.assignments) if (wanted(a.staffId)) people.add(a.staffId);
  if (input.staffIds) for (const id of input.staffIds) people.add(id);

  const sheets: WorkforceTimesheetWire[] = [];
  for (const staffId of [...people].sort()) {
    const paired = pairEntries(byStaff.get(staffId) ?? [], input.shifts, timeZone, now);
    const clocked = new Set(paired.flatMap((e) => (e.shiftId ? [e.shiftId] : [])));
    for (const a of input.assignments) {
      if (a.staffId !== staffId || clocked.has(a.shiftId)) continue;
      const s = input.shifts.get(a.shiftId);
      if (!s || s.endsAt.getTime() > now.getTime()) continue;
      clocked.add(a.shiftId);
      paired.push({
        date: localDateOf(s.startsAt, timeZone),
        shiftId: s.id,
        inEventId: null,
        outEventId: null,
        inAt: null,
        outAt: null,
        workedMinutes: 0,
        scheduledMinutes: shiftMinutes(s),
        flags: ordered([
          "no_clock",
          ...(s.offSite ? (["off_site"] as const) : []),
          ...(s.remoteAllowed ? (["remote"] as const) : []),
        ]),
      });
    }
    const entries = paired
      .filter((e) => e.date >= from && e.date <= to)
      .sort(
        (a, b) =>
          startOf(a, input.shifts).localeCompare(startOf(b, input.shifts)) ||
          (a.shiftId ?? "").localeCompare(b.shiftId ?? ""),
      );
    if (entries.length === 0 && !(input.staffIds?.has(staffId) ?? false)) continue;
    const shiftIds = new Set(entries.flatMap((e) => (e.shiftId ? [e.shiftId] : [])));
    let scheduled = 0;
    for (const id of shiftIds) {
      const s = input.shifts.get(id);
      if (s) scheduled += shiftMinutes(s);
    }
    sheets.push({
      staffId,
      from,
      to,
      entries,
      workedMinutes: entries.reduce((n, e) => n + e.workedMinutes, 0),
      scheduledMinutes: scheduled,
      exceptions: entries.filter((e) => e.flags.some((f) => !QUIET.has(f))).length,
    });
  }
  return sheets;
}

/** A whole number of minutes, 0..DUTY_MARGIN_MAX (absent = 0). */
export function checkMargin(v: unknown, field: string): number {
  if (v === undefined || v === null) return 0;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > DUTY_MARGIN_MAX)
    throw new InvalidInputError(
      `${field} is a whole number of minutes from 0 to ${DUTY_MARGIN_MAX}`,
    );
  return v;
}

/** The duties whose window, widened by `before` / `after` minutes, holds `at` (earliest first). */
export function dutiesAt(
  duties: readonly WorkforceDutyWire[],
  at: Date,
  before: number,
  after: number,
  venueId?: string,
): WorkforceDutyWire[] {
  const t = at.getTime();
  return duties
    .filter(
      (d) =>
        (!venueId || d.venueId === venueId) &&
        Date.parse(d.startsAt) - before * MINUTE_MS <= t &&
        t < Date.parse(d.endsAt) + after * MINUTE_MS,
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.shiftId.localeCompare(b.shiftId));
}

/** Clocked in: the last event at or before the instant is an `in`. */
export function isClockedIn(lastKind: string | null): boolean {
  return lastKind === "in";
}
