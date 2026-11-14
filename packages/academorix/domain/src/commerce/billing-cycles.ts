import type { IsoDate } from "../ids";
import { addDaysIso, addMonthsIso, daysFrom, mulDivRound } from "./amounts";

/*
 * Billing cycles (owner decision D1, 2026-11-14; billing day 1 items 4 and 5). Pure.
 *
 *   cycleAnchor = calendar_month      every cycle starts on the 1st (a termly / annual cadence runs
 *                                     that many months from a 1st). A membership that starts on
 *                                     any other day pays a FIRST, PARTIAL cycle up to the end of
 *                                     its block, prorated by days in price (half-up) and in
 *                                     sessions (rounded UP: the family's favour).
 *   cycleAnchor = subscription_start  cycles roll from the start date; no first partial cycle.
 *
 *   allowanceMode = weekly_frequency  "2 times a week": a cycle grants the sessions of each week
 *                                     (Monday–Sunday) it touches. A whole week gives the full
 *                                     number; a week cut by the cycle's edge gives the plan's
 *                                     allowed days that fall inside the cycle (at most the full
 *                                     number), or — with no allowed days set — its share of seven
 *                                     days, rounded up.
 */

export type CycleAnchor = "calendar_month" | "subscription_start";

export interface FirstCycle {
  /** The days this membership pays for in its first cycle. */
  periodStart: IsoDate;
  periodEnd: IsoDate;
  /** The first renewal (the start of the next full cycle). */
  nextBillOn: IsoDate;
  /** The full cycle the first period is part of (its own start, for calendar months the 1st). */
  cycleStart: IsoDate;
  /** Days paid for and days in the full cycle (equal when nothing is prorated). */
  days: number;
  ofDays: number;
  prorated: boolean;
}

/** The first cycle of a membership starting on `startsOn` with a cadence of `months`. */
export function firstCycle(startsOn: IsoDate, months: number, anchor: CycleAnchor): FirstCycle {
  const cycleStart = anchor === "calendar_month" ? `${startsOn.slice(0, 7)}-01` : startsOn;
  const nextBillOn = addMonthsIso(cycleStart, months);
  const periodEnd = addDaysIso(nextBillOn, -1);
  const ofDays = daysFrom(cycleStart, periodEnd) + 1;
  const days = daysFrom(startsOn, periodEnd) + 1;
  return {
    periodStart: startsOn,
    periodEnd,
    nextBillOn,
    cycleStart,
    days,
    ofDays,
    prorated: days < ofDays,
  };
}

export interface FirstCycleCharge {
  priceMinor: number;
  /** Sessions of a fixed-cycle plan for the first period (null for other modes). */
  sessions: number | null;
}

/**
 * The first period's price (half-up, integer minor units) and fixed-cycle sessions (rounded UP —
 * a family never loses a part session to rounding).
 */
export function prorateFirstCycle(input: {
  priceMinor: number;
  sessionsPerCycle: number | null;
  days: number;
  ofDays: number;
}): FirstCycleCharge {
  const { priceMinor, sessionsPerCycle, days, ofDays } = input;
  if (days >= ofDays) return { priceMinor, sessions: sessionsPerCycle };
  return {
    priceMinor: mulDivRound(priceMinor, days, ofDays),
    sessions: sessionsPerCycle === null ? null : Math.ceil((sessionsPerCycle * days) / ofDays),
  };
}

export interface WeekShare {
  from: IsoDate;
  to: IsoDate;
  units: number;
}

/** 0 = Sunday … 6 = Saturday, the way plan terms spell `allowedDays`. */
const weekday = (d: IsoDate) => new Date(`${d}T00:00:00Z`).getUTCDay();

/** Weekly-frequency units for the cycle `[start, end]` (inclusive), week by week. */
export function weeklyAllowanceUnits(input: {
  perWeek: number;
  start: IsoDate;
  end: IsoDate;
  allowedDays?: readonly number[];
}): { units: number; weeks: WeekShare[] } {
  const { perWeek, start, end } = input;
  const allowed = input.allowedDays ?? [];
  const weeks: WeekShare[] = [];
  if (perWeek <= 0 || end < start) return { units: 0, weeks };
  let from = start;
  while (from <= end) {
    // The week's Sunday (weeks run Monday to Sunday), cut at the cycle's end.
    const toSunday = (7 - weekday(from)) % 7;
    const sunday = addDaysIso(from, toSunday);
    const to = sunday < end ? sunday : end;
    const days = daysFrom(from, to) + 1;
    let units: number;
    if (days === 7) units = perWeek;
    else if (allowed.length) {
      let n = 0;
      for (let d = from; d <= to; d = addDaysIso(d, 1)) if (allowed.includes(weekday(d))) n++;
      units = Math.min(perWeek, n);
    } else units = Math.ceil((perWeek * days) / 7);
    weeks.push({ from, to, units });
    from = addDaysIso(to, 1);
  }
  return { units: weeks.reduce((s, w) => s + w.units, 0), weeks };
}

/** "18 of 30 days: 5 of 8 sessions" — how a first cycle was worked out, for the family and staff. */
export function firstCycleWorking(input: {
  days: number;
  ofDays: number;
  sessions: number | null;
  ofSessions: number | null;
}): string {
  const base = `${input.days} of ${input.ofDays} days`;
  return input.sessions !== null && input.ofSessions !== null
    ? `${base}: ${input.sessions} of ${input.ofSessions} sessions`
    : base;
}
