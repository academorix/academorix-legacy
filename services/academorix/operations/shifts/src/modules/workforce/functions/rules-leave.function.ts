import { InvalidInputError, parseIsoDate } from "@academorix/domain";

import {
  AVAILABILITY_KINDS,
  cleanNote,
  countDays,
  dateRangesOverlap,
  LEAVE_KINDS,
  windowsOverlap,
  type AvailabilityKind,
  type LeaveKind,
  type LeaveState,
} from "./rules.function";

/*
 * W4, availability and leave with balances: the pure half (no I/O, no Encore). `api-leave.ts`
 * reads the rows and applies these. The availability evaluation (a date overrides the week, an
 * unavailable window blocks, available windows must contain the shift) lives in
 * `rules-eligibility.ts` and is not repeated here: this file only checks what is stored.
 *
 * Refusals are `LeaveRuleError`s carrying a registered `workforce_*` code; the endpoint maps
 * `kind` onto the API error (`invalid` -> invalid_argument, `precondition` -> failed_precondition).
 *
 * Exported signatures (keep this block current):
 *
 *   MAX_AVAILABILITY_WINDOWS = 40, MAX_LEAVE_SPAN_DAYS = 366, MAX_ENTITLED_DAYS = 366
 *   class LeaveRuleError { code; kind: "invalid" | "precondition" }
 *   interface CleanWindow { kind; weekday; onDate; fromMinute; toMinute; available; note }
 *   parseAvailability(input: unknown): CleanWindow[]         validates the whole replacement set
 *   interface CleanLeave { kind; fromDate; toDate; days; note }
 *   parseLeaveRequest(input: unknown): CleanLeave
 *   parseBalance(year: unknown, kind: unknown, entitledDays: unknown): { year; kind; entitledDays }
 *   daysUntil(today: string, date: string): number            whole calendar days from today to date
 *   assertNotice(kind: LeaveKind, fromDate: string, today: string, noticeDays: number): void
 *   yearsOf(fromDate: string, toDate: string): number[]       the calendar years a range touches
 *   splitDaysByYear(fromDate, toDate, days): Map<number, number>   stated days split by year
 *   interface LeaveSpan { kind; state; fromDate; toDate; days; id? }
 *   usedDays(requests: LeaveSpan[], year: number, kind: LeaveKind, exceptId?: string): number
 *   remainingDays(entitled: number, used: number): number
 *   assertWithinBalance(year: number, entitled: number, used: number, add: number): void
 *   overlapsLive(requests: LeaveSpan[], fromDate, toDate, exceptId?): boolean   requested / approved
 */

export const MAX_AVAILABILITY_WINDOWS = 40;
export const MAX_LEAVE_SPAN_DAYS = 366;
export const MAX_ENTITLED_DAYS = 366;

export type LeaveRuleCode =
  | "workforce_invalid_argument"
  | "workforce_availability_invalid"
  | "workforce_availability_overlap"
  | "workforce_leave_dates_invalid"
  | "workforce_leave_notice_too_short"
  | "workforce_leave_balance_exceeded";

export class LeaveRuleError extends Error {
  constructor(
    readonly code: LeaveRuleCode,
    message: string,
    readonly kind: "invalid" | "precondition" = "invalid",
  ) {
    super(message);
    this.name = "LeaveRuleError";
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isWhole = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** A note: trimmed text or null; too long or not text is a refusal with `code`. */
function note(v: unknown, field: string, code: LeaveRuleCode): string | null {
  try {
    return cleanNote(v, field);
  } catch (e) {
    if (e instanceof InvalidInputError) throw new LeaveRuleError(code, e.message);
    throw e;
  }
}

function dateOf(v: unknown, field: string, code: LeaveRuleCode): string {
  try {
    return parseIsoDate(v, field);
  } catch (e) {
    if (e instanceof InvalidInputError) throw new LeaveRuleError(code, e.message);
    throw e;
  }
}

// --- availability -------------------------------------------------------------------------------

export interface CleanWindow {
  kind: AvailabilityKind;
  weekday: number | null;
  onDate: string | null;
  fromMinute: number;
  toMinute: number;
  available: boolean;
  note: string | null;
}

const CODE_A = "workforce_availability_invalid" as const;
const invalidWindow = (i: number, message: string) =>
  new LeaveRuleError(CODE_A, `window ${i + 1}: ${message}`);

function parseWindow(raw: unknown, i: number): CleanWindow {
  if (!isRecord(raw)) throw invalidWindow(i, "must be an object");
  const kind = raw.kind;
  if (typeof kind !== "string" || !(AVAILABILITY_KINDS as readonly string[]).includes(kind))
    throw invalidWindow(i, "kind is weekly or date");
  const { weekday, onDate, fromMinute, toMinute, available } = raw;
  let day: { weekday: number | null; onDate: string | null };
  if (kind === "weekly") {
    if (!isWhole(weekday, 0, 6)) throw invalidWindow(i, "a weekly window needs weekday 0 to 6");
    if (onDate !== undefined && onDate !== null)
      throw invalidWindow(i, "a weekly window has no onDate");
    day = { weekday, onDate: null };
  } else {
    if (typeof onDate !== "string") throw invalidWindow(i, "a date window needs onDate");
    if (weekday !== undefined && weekday !== null)
      throw invalidWindow(i, "a date window has no weekday");
    day = { weekday: null, onDate: dateOf(onDate, `window ${i + 1} onDate`, CODE_A) };
  }
  if (!isWhole(fromMinute, 0, 1440) || !isWhole(toMinute, 0, 1440))
    throw invalidWindow(i, "fromMinute and toMinute are whole minutes from 0 to 1440");
  if (fromMinute >= toMinute) throw invalidWindow(i, "fromMinute must be before toMinute");
  if (typeof available !== "boolean") throw invalidWindow(i, "available is true or false");
  return {
    kind: kind as AvailabilityKind,
    ...day,
    fromMinute,
    toMinute,
    available,
    note: note(raw.note, `window ${i + 1} note`, CODE_A),
  };
}

/**
 * The caller's whole replacement set: every window valid, at most 40, and no two windows of the
 * same day (weekday or date) and the same `available` flag overlapping (touching ends are fine).
 * An empty list clears the person's windows.
 */
export function parseAvailability(input: unknown): CleanWindow[] {
  if (!Array.isArray(input)) throw new LeaveRuleError(CODE_A, "windows must be a list");
  if (input.length > MAX_AVAILABILITY_WINDOWS)
    throw new LeaveRuleError(CODE_A, `at most ${MAX_AVAILABILITY_WINDOWS} windows`);
  const windows = input.map(parseWindow);
  const groups = new Map<string, CleanWindow[]>();
  for (const w of windows) {
    const key = `${w.kind === "weekly" ? `w${w.weekday}` : `d${w.onDate}`}:${w.available}`;
    groups.set(key, [...(groups.get(key) ?? []), w]);
  }
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => a.fromMinute - b.fromMinute);
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1]!;
      const b = sorted[i]!;
      if (
        windowsOverlap(
          { start: a.fromMinute, end: a.toMinute },
          { start: b.fromMinute, end: b.toMinute },
        )
      )
        throw new LeaveRuleError(
          "workforce_availability_overlap",
          "two windows of the same day and kind overlap",
        );
    }
  }
  return windows;
}

// --- leave --------------------------------------------------------------------------------------

export interface CleanLeave {
  kind: LeaveKind;
  fromDate: string;
  toDate: string;
  days: number;
  note: string | null;
}

const CODE_L = "workforce_leave_dates_invalid" as const;

/**
 * A request's fields: a known kind, real dates with `toDate` on or after `fromDate` (a range of
 * at most 366 days), and `days` a whole number from 1 to the range's calendar span.
 */
export function parseLeaveRequest(input: unknown): CleanLeave {
  if (!isRecord(input)) throw new LeaveRuleError("workforce_invalid_argument", "invalid request");
  const { kind, days } = input;
  if (typeof kind !== "string" || !(LEAVE_KINDS as readonly string[]).includes(kind))
    throw new LeaveRuleError("workforce_invalid_argument", "kind is annual, sick, unpaid or other");
  const fromDate = dateOf(input.fromDate, "fromDate", CODE_L);
  const toDate = dateOf(input.toDate, "toDate", CODE_L);
  if (toDate < fromDate)
    throw new LeaveRuleError(CODE_L, "the end date must not be before the start date");
  const span = countDays(fromDate, toDate);
  if (span > MAX_LEAVE_SPAN_DAYS)
    throw new LeaveRuleError(CODE_L, `a request covers at most ${MAX_LEAVE_SPAN_DAYS} days`);
  if (!isWhole(days, 1, span))
    throw new LeaveRuleError(CODE_L, `days is a whole number from 1 to ${span}`);
  return {
    kind: kind as LeaveKind,
    fromDate,
    toDate,
    days,
    note: note(input.note, "note", "workforce_invalid_argument"),
  };
}

/** An entitlement to set: a plausible year, a known kind and whole days from 0 to 366. */
export function parseBalance(
  year: unknown,
  kind: unknown,
  entitledDays: unknown,
): { year: number; kind: LeaveKind; entitledDays: number } {
  if (!isWhole(year, 2000, 2100))
    throw new LeaveRuleError(
      "workforce_invalid_argument",
      "year is a whole year from 2000 to 2100",
    );
  if (typeof kind !== "string" || !(LEAVE_KINDS as readonly string[]).includes(kind))
    throw new LeaveRuleError("workforce_invalid_argument", "kind is annual, sick, unpaid or other");
  if (!isWhole(entitledDays, 0, MAX_ENTITLED_DAYS))
    throw new LeaveRuleError(
      "workforce_invalid_argument",
      `entitledDays is a whole number from 0 to ${MAX_ENTITLED_DAYS}`,
    );
  return { year, kind: kind as LeaveKind, entitledDays };
}

const DAY_MS = 86_400_000;
const dayNumber = (date: string): number => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

/** Whole calendar days from `today` to `date` (negative when `date` has passed). */
export function daysUntil(today: string, date: string): number {
  return dayNumber(parseIsoDate(date)) - dayNumber(parseIsoDate(today));
}

/**
 * The notice rule: annual leave must start at least `noticeDays` whole days after `today` (the
 * academy's local date). Other kinds are never held to it, and 0 means no rule.
 */
export function assertNotice(
  kind: LeaveKind,
  fromDate: string,
  today: string,
  noticeDays: number,
): void {
  if (kind !== "annual" || noticeDays <= 0) return;
  if (daysUntil(today, fromDate) < noticeDays)
    throw new LeaveRuleError(
      "workforce_leave_notice_too_short",
      `annual leave needs at least ${noticeDays} day${noticeDays === 1 ? "" : "s"} of notice`,
      "precondition",
    );
}

// --- balances -----------------------------------------------------------------------------------

/** The calendar years a date range touches, in order. */
export function yearsOf(fromDate: string, toDate: string): number[] {
  const first = Number(fromDate.slice(0, 4));
  const last = Number(toDate.slice(0, 4));
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/**
 * The stated working days split across the calendar years a request touches, in proportion to
 * the calendar days in each (cumulative rounding, so the parts always add up to `days`).
 */
export function splitDaysByYear(
  fromDate: string,
  toDate: string,
  days: number,
): Map<number, number> {
  const years = yearsOf(fromDate, toDate);
  const out = new Map<number, number>();
  if (years.length === 1) return out.set(years[0]!, days);
  const total = countDays(fromDate, toDate);
  let covered = 0;
  let given = 0;
  for (const y of years) {
    const start = fromDate > `${y}-01-01` ? fromDate : `${y}-01-01`;
    const end = toDate < `${y}-12-31` ? toDate : `${y}-12-31`;
    covered += countDays(start, end);
    const upTo = Math.round((days * covered) / total);
    out.set(y, upTo - given);
    given = upTo;
  }
  return out;
}

export interface LeaveSpan {
  id?: string;
  kind: LeaveKind;
  state: LeaveState;
  fromDate: string;
  toDate: string;
  days: number;
}

/** Days used in a year and kind: the APPROVED requests' days, split by year, minus `exceptId`. */
export function usedDays(
  requests: readonly LeaveSpan[],
  year: number,
  kind: LeaveKind,
  exceptId?: string,
): number {
  let used = 0;
  for (const r of requests) {
    if (r.state !== "approved" || r.kind !== kind || (exceptId && r.id === exceptId)) continue;
    used += splitDaysByYear(r.fromDate, r.toDate, r.days).get(year) ?? 0;
  }
  return used;
}

/** What is left of an entitlement (negative when more was approved than the entitlement). */
export const remainingDays = (entitled: number, used: number): number => entitled - used;

/** Refuses when `add` more days would pass the entitlement of `year` (`add` of 0 always passes). */
export function assertWithinBalance(
  year: number,
  entitled: number,
  used: number,
  add: number,
): void {
  // A year the request puts no days in (a range split across years) is never refused here, even
  // when that year was already overdrawn by earlier approvals.
  if (add === 0) return;
  if (used + add > entitled)
    throw new LeaveRuleError(
      "workforce_leave_balance_exceeded",
      `only ${Math.max(0, entitled - used)} annual leave day${
        entitled - used === 1 ? "" : "s"
      } left for ${year}`,
      "precondition",
    );
}

/** Another requested or approved request of the same staff member shares a day with the range. */
export function overlapsLive(
  requests: readonly LeaveSpan[],
  fromDate: string,
  toDate: string,
  exceptId?: string,
): boolean {
  return requests.some(
    (r) =>
      (r.state === "requested" || r.state === "approved") &&
      r.id !== exceptId &&
      dateRangesOverlap({ from: r.fromDate, to: r.toDate }, { from: fromDate, to: toDate }),
  );
}
