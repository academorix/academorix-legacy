/**
 * Recurring hires and refundable deposits (row 2.34).
 *
 * A hire series is a weekly rule (weekdays × a local time window, every N weeks, between two
 * local dates). Each occurrence is an ordinary booking, checked by the same conflict engine,
 * so one can be skipped or cancelled without touching the others. A deposit is a fixed amount
 * taken with the hire (once for a series) and released or kept after the last hire ended.
 */
import type { Iso, IsoDate } from "../core/ids";
import { zonedWallToUtc } from "../scheduling/timezone";
import { addDays, clockMinutes, isClockTime, weekdayOf, type DayOfWeek } from "./hours";

export interface HireSeriesRule {
  /** 0 = Sunday … 6 = Saturday, in the academy's zone. */
  weekdays: readonly DayOfWeek[];
  /** Local `HH:mm`. */
  from: string;
  /** Local `HH:mm` (`24:00` allowed), after `from`. */
  to: string;
  firstDate: IsoDate;
  lastDate: IsoDate;
  /** 1 = every week, 2 = every other week … */
  everyWeeks: number;
}

export interface HireOccurrence {
  date: IsoDate;
  start: Iso;
  end: Iso;
}

/** A series never makes more bookings than this, and never runs longer than a year. */
export const MAX_SERIES_OCCURRENCES = 60;
export const MAX_SERIES_DAYS = 366;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function daysBetween(from: IsoDate, to: IsoDate) {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

export function validateHireSeriesRule(r: HireSeriesRule): string | null {
  if (!DATE.test(r.firstDate) || !DATE.test(r.lastDate)) return "Dates use YYYY-MM-DD";
  if (r.lastDate < r.firstDate) return "The last date must be on or after the first";
  if (daysBetween(r.firstDate, r.lastDate) > MAX_SERIES_DAYS)
    return "A recurring hire runs for a year at most";
  if (!r.weekdays.length) return "Choose at least one day of the week";
  if (r.weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6))
    return "Days of the week are 0 (Sunday) to 6 (Saturday)";
  if (new Set(r.weekdays).size !== r.weekdays.length) return "A day of the week is listed twice";
  if (!isClockTime(r.from) || !isClockTime(r.to) || r.from === "24:00") return "Times use HH:mm";
  if (clockMinutes(r.to) <= clockMinutes(r.from)) return "The hire must start before it ends";
  if (!Number.isInteger(r.everyWeeks) || r.everyWeeks < 1 || r.everyWeeks > 8)
    return "Repeat every 1 to 8 weeks";
  const count = hireSeriesDates(r).length;
  if (count === 0) return "No day in that range matches the chosen days";
  if (count > MAX_SERIES_OCCURRENCES)
    return `A recurring hire makes at most ${MAX_SERIES_OCCURRENCES} bookings — shorten the range`;
  return null;
}

/** The local dates the rule lands on, in order. Weeks count from the first date's week. */
export function hireSeriesDates(r: HireSeriesRule): IsoDate[] {
  const out: IsoDate[] = [];
  const span = Math.min(daysBetween(r.firstDate, r.lastDate), MAX_SERIES_DAYS);
  // Sunday of the first date's week anchors "every N weeks".
  const anchor = addDays(r.firstDate, -weekdayOf(r.firstDate));
  const every = Math.max(1, Math.trunc(r.everyWeeks) || 1);
  for (let i = 0; i <= span; i += 1) {
    const date = addDays(r.firstDate, i);
    if (!r.weekdays.includes(weekdayOf(date))) continue;
    const week = Math.floor(daysBetween(anchor, date) / 7);
    if (week % every !== 0) continue;
    out.push(date);
  }
  return out;
}

/** Every occurrence as instants in `timeZone`. */
export function hireSeriesOccurrences(r: HireSeriesRule, timeZone: string): HireOccurrence[] {
  return hireSeriesDates(r).map((date) => {
    const start = zonedWallToUtc(`${date}T${r.from}`, timeZone);
    const end =
      r.to === "24:00"
        ? zonedWallToUtc(`${addDays(date, 1)}T00:00`, timeZone)
        : zonedWallToUtc(`${date}T${r.to}`, timeZone);
    return { date, start: start.toISOString() as Iso, end: end.toISOString() as Iso };
  });
}

/** One line for a list: "Mon, Wed · 18:00–19:30 · every 2 weeks". */
export function describeHireSeriesRule(
  r: Pick<HireSeriesRule, "weekdays" | "from" | "to" | "everyWeeks">,
  weekdayLabel: Readonly<Record<number, string>>,
): string {
  const days = [...r.weekdays].sort((a, b) => a - b).map((d) => weekdayLabel[d] ?? String(d));
  const every = r.everyWeeks === 1 ? "every week" : `every ${r.everyWeeks} weeks`;
  return `${days.join(", ")} · ${r.from}–${r.to} · ${every}`;
}

// --- deposits ------------------------------------------------------------------------------------

/**
 * none     — the hire carries no deposit;
 * pending  — charged on the hire's order, not paid yet;
 * held     — paid (or recorded as taken by staff for an external hirer);
 * released — given back in full after the hire;
 * kept     — kept by the academy (damage, no-show), with a reason.
 */
export type DepositStatus = "none" | "pending" | "held" | "released" | "kept";
export type DepositDecision = "release" | "keep";

export const DEPOSIT_STATUS_LABEL: Readonly<Record<DepositStatus, string>> = {
  none: "No deposit",
  pending: "Deposit due",
  held: "Deposit held",
  released: "Deposit released",
  kept: "Deposit kept",
};

/**
 * Why a deposit can't be settled yet (null = it can). `lastEnd` is the end of the hire — for
 * a series, of its last live occurrence. A cancelled hire's deposit can be settled at once.
 */
export function depositDecisionBlocker(
  d: { status: DepositStatus; lastEnd: Iso; cancelled: boolean },
  decision: DepositDecision,
  reason: string,
  now: Date,
): string | null {
  if (d.status === "none") return "This hire has no deposit";
  if (d.status === "pending") return "The deposit hasn't been paid yet";
  if (d.status === "released" || d.status === "kept") return "The deposit was already settled";
  if (!d.cancelled && new Date(d.lastEnd).getTime() > now.getTime())
    return "Settle the deposit after the hire has ended";
  if (decision === "keep" && !reason.trim())
    return "Say why the deposit is kept — the hirer sees it";
  if (reason.length > 300) return "Keep the reason under 300 characters";
  return null;
}
