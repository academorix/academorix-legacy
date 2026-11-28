import { mulDivRound } from "@academorix/domain";

/*
 * Hourly pay and overtime from approved hours (ACA-1346, W9). Pure rules: no I/O, integer minor
 * units, whole minutes.
 *
 * CTO decision (26 Nov, final): the hourly pay model and the overtime rules are academy settings
 * (`finance.payroll.hours.*`, ./settings-definitions.ts) whose defaults follow UAE labour law
 * (Federal Decree-Law 33 of 2021, articles 17 to 21): 8 hours a day and 48 a week, 2 hours less a
 * day in Ramadan, overtime at the hourly wage + 25% (+ 50% between 10 pm and 4 am), and work on a
 * rest day or public holiday either given a substitute rest day or paid + 50%. Counsel reads the
 * default table later; it is not a blocker. An academy may only choose a HIGHER premium than the
 * default (the bounds below), never a lower one.
 *
 * How a period's minutes are split, per person:
 *   - Only closed stretches count (an `in` paired with its `out`). A stretch flagged missing_in,
 *     missing_out, in_progress or no_clock is held: not paid, counted in `heldEntries`.
 *   - A rest day (the academy's weekly rest days) or a listed public holiday: every minute worked is
 *     rest-day work (paid at the rate, plus the premium or owed a substitute day), never regular.
 *   - Any other day, in clock order: the first `dailyHours` (less the Ramadan reduction on a Ramadan
 *     day) are regular while the week still has room; the rest are overtime. The week is the ISO week
 *     (Monday first), counted cumulatively from its Monday: once the week's regular minutes reach
 *     `weeklyHours` (less the Ramadan reduction for each Ramadan day worked so far that week), later
 *     minutes are overtime. The caller passes the stretches from the Monday of the period's first
 *     week, so a week across two months is judged the same way in both runs; minutes before the
 *     period only fill the week, they are never paid twice.
 *   - Overtime minutes between 10 pm and 4 am (local time) take the night premium instead.
 */

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export const WEEKDAYS: readonly Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/** Work on a rest day or public holiday: paid + `restDayPremiumBps`, or a substitute day owed. */
export type RestDayRule = "premium" | "substitute";
export const REST_DAY_RULES: readonly RestDayRule[] = ["premium", "substitute"];

export interface DateRange {
  from: string;
  to: string;
}

export interface HoursRule {
  dailyHours: number;
  weeklyHours: number;
  ramadanReductionHours: number;
  ramadanPeriods: readonly DateRange[];
  overtimePremiumBps: number;
  nightOvertimePremiumBps: number;
  restDays: readonly Weekday[];
  holidays: readonly string[];
  restDayRule: RestDayRule;
  restDayPremiumBps: number;
}

/** The UAE defaults (CTO decision 26 Nov). Ramadan and holiday dates are the academy's to list. */
export const UAE_HOURS_DEFAULTS: HoursRule = {
  dailyHours: 8,
  weeklyHours: 48,
  ramadanReductionHours: 2,
  ramadanPeriods: [],
  overtimePremiumBps: 2_500,
  nightOvertimePremiumBps: 5_000,
  restDays: ["fri"],
  holidays: [],
  restDayRule: "premium",
  restDayPremiumBps: 5_000,
};

/** The night window for overtime (law, not a setting): 10 pm to 4 am local time. */
export const NIGHT_FROM_MINUTE = 22 * 60;
export const NIGHT_TO_MINUTE = 4 * 60;
/** More overtime than this on one day is flagged on the payslip (the law's 2-hour daily limit). */
export const DAILY_OVERTIME_LIMIT_MINUTES = 120;

export const HOURS_SETTINGS_PREFIX = "finance.payroll.hours.";
export const HOURS_SETTING_KEYS = {
  dailyHours: "finance.payroll.hours.dailyHours",
  weeklyHours: "finance.payroll.hours.weeklyHours",
  ramadanReductionHours: "finance.payroll.hours.ramadanReductionHours",
  ramadanPeriods: "finance.payroll.hours.ramadanPeriods",
  overtimePremiumBps: "finance.payroll.hours.overtimePremiumBps",
  nightOvertimePremiumBps: "finance.payroll.hours.nightOvertimePremiumBps",
  restDays: "finance.payroll.hours.restDays",
  holidays: "finance.payroll.hours.holidays",
  restDayRule: "finance.payroll.hours.restDayRule",
  restDayPremiumBps: "finance.payroll.hours.restDayPremiumBps",
} as const satisfies Record<keyof HoursRule, string>;

// --- validation (shared with the setting definitions) ------------------------------------------------

const wholeBetween = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** A real calendar date written YYYY-MM-DD. */
export function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const MAX_RAMADAN_DAYS = 40;

/** "2027-02-08..2027-03-09" → a range of at most 40 days, or null. */
export function parseDateRange(v: unknown): DateRange | null {
  if (typeof v !== "string") return null;
  const [, from, to] = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(v.trim()) ?? [];
  if (!isIsoDate(from) || !isIsoDate(to) || to < from) return null;
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
  return days < MAX_RAMADAN_DAYS ? { from, to } : null;
}

export const dailyHoursError = (v: unknown): string | null =>
  wholeBetween(v, 1, 12) ? null : "Choose 1 to 12 hours";
export const weeklyHoursError = (v: unknown): string | null =>
  wholeBetween(v, 1, 72) ? null : "Choose 1 to 72 hours";
export const ramadanReductionError = (v: unknown): string | null =>
  wholeBetween(v, 0, 4) ? null : "Choose 0 to 4 hours";
/** A premium at least the legal default and at most 200%. */
export const premiumError =
  (min: number) =>
  (v: unknown): string | null =>
    wholeBetween(v, min, 20_000) ? null : `Choose ${min / 100}% to 200% (in basis points)`;
export const restDaysError = (v: unknown): string | null =>
  Array.isArray(v) &&
  v.length <= 7 &&
  new Set(v).size === v.length &&
  v.every((d) => (WEEKDAYS as readonly unknown[]).includes(d))
    ? null
    : "Choose days of the week, each once";
export const holidaysError = (v: unknown): string | null =>
  Array.isArray(v) && v.length <= 60 && v.every(isIsoDate)
    ? null
    : "List the holidays as YYYY-MM-DD dates (60 at most)";
export const ramadanPeriodsError = (v: unknown): string | null =>
  Array.isArray(v) && v.length <= 10 && v.every((x) => parseDateRange(x) !== null)
    ? null
    : "List each period as YYYY-MM-DD..YYYY-MM-DD (10 at most, each under 40 days)";

/** Setting Values → the rule; a missing or unusable value takes the UAE default. */
export function hoursRuleFrom(entries: readonly { key: string; value: unknown }[]): HoursRule {
  const v = (k: keyof HoursRule) => entries.find((e) => e.key === HOURS_SETTING_KEYS[k])?.value;
  const int = (k: keyof HoursRule, error: (x: unknown) => string | null, fallback: number) => {
    const x = v(k);
    return error(x) === null ? (x as number) : fallback;
  };
  const d = UAE_HOURS_DEFAULTS;
  const restDays = v("restDays");
  const holidays = v("holidays");
  const ramadan = v("ramadanPeriods");
  const restDayRule = v("restDayRule");
  return {
    dailyHours: int("dailyHours", dailyHoursError, d.dailyHours),
    weeklyHours: int("weeklyHours", weeklyHoursError, d.weeklyHours),
    ramadanReductionHours: int(
      "ramadanReductionHours",
      ramadanReductionError,
      d.ramadanReductionHours,
    ),
    ramadanPeriods:
      ramadanPeriodsError(ramadan) === null
        ? (ramadan as unknown[]).map((x) => parseDateRange(x)!)
        : d.ramadanPeriods,
    overtimePremiumBps: int(
      "overtimePremiumBps",
      premiumError(d.overtimePremiumBps),
      d.overtimePremiumBps,
    ),
    nightOvertimePremiumBps: int(
      "nightOvertimePremiumBps",
      premiumError(d.nightOvertimePremiumBps),
      d.nightOvertimePremiumBps,
    ),
    restDays: restDaysError(restDays) === null ? (restDays as Weekday[]) : d.restDays,
    holidays: holidaysError(holidays) === null ? (holidays as string[]) : d.holidays,
    restDayRule: (REST_DAY_RULES as readonly unknown[]).includes(restDayRule)
      ? (restDayRule as RestDayRule)
      : d.restDayRule,
    restDayPremiumBps: int(
      "restDayPremiumBps",
      premiumError(d.restDayPremiumBps),
      d.restDayPremiumBps,
    ),
  };
}

// --- dates and clock ---------------------------------------------------------------------------------

const DAY_MS = 86_400_000;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const dateOf = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

/** The weekday of a YYYY-MM-DD date. */
export function weekdayOf(date: string): Weekday {
  // getUTCDay: 0 = Sunday.
  return WEEKDAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]!;
}

/** The Monday of the ISO week holding `date`. */
export function mondayOf(date: string): string {
  const n = dayNumber(date);
  return dateOf(n - ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
}

const inRanges = (date: string, ranges: readonly DateRange[]) =>
  ranges.some((r) => date >= r.from && date <= r.to);

const clocks = new Map<string, Intl.DateTimeFormat>();

/** The local minute of the day (0..1439) of an ISO instant in an IANA time zone. */
export function localMinute(iso: string, timeZone: string): number {
  let f = clocks.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    clocks.set(timeZone, f);
  }
  const parts = f.formatToParts(new Date(iso));
  const num = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return (num("hour") % 24) * 60 + num("minute");
}

const overlap = (a0: number, a1: number, b0: number, b1: number) =>
  Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/**
 * Minutes of [start, start + length) inside the night window, where `start` is a local minute of the
 * day (0..1439) and the stretch may run past midnight.
 */
export function nightMinutes(start: number, length: number): number {
  if (length <= 0) return 0;
  const end = start + length;
  let n = 0;
  for (let base = Math.floor(start / 1440) * 1440; base < end; base += 1440) {
    n += overlap(start, end, base, base + NIGHT_TO_MINUTE);
    n += overlap(start, end, base + NIGHT_FROM_MINUTE, base + 1440);
  }
  return n;
}

// --- splitting a period's minutes --------------------------------------------------------------------

/** One worked stretch from the timesheet (the fields of the workforce contract finance reads). */
export interface WorkedStretch {
  /** Local date (academy time zone) of the clock-in. */
  date: string;
  inAt: string | null;
  outAt: string | null;
  workedMinutes: number;
  flags: readonly string[];
  /** The source record shown on the payslip line (the clock-in event id). */
  ref: string;
}

/** Flags that keep a stretch off the payslip until a person closes it. */
export const OPEN_FLAGS: ReadonlySet<string> = new Set([
  "missing_in",
  "missing_out",
  "in_progress",
  "no_clock",
]);

export interface HoursBreakdown {
  regularMinutes: number;
  overtimeMinutes: number;
  nightOvertimeMinutes: number;
  restDayMinutes: number;
  /** Distinct rest days and holidays worked in the period. */
  restDayDates: string[];
  /** Stretches in the period still open (not paid yet). */
  heldEntries: number;
  /** Days in the period with more overtime than the daily limit. */
  overtimeLimitDays: number;
  refs: { regular: string[]; overtime: string[]; nightOvertime: string[]; restDay: string[] };
}

/** Split one person's stretches into regular, overtime, night overtime and rest-day minutes. */
export function splitHours(input: {
  stretches: readonly WorkedStretch[];
  period: { start: string; end: string };
  rule: HoursRule;
  timeZone: string;
}): HoursBreakdown {
  const { period, rule, timeZone } = input;
  const out: HoursBreakdown = {
    regularMinutes: 0,
    overtimeMinutes: 0,
    nightOvertimeMinutes: 0,
    restDayMinutes: 0,
    restDayDates: [],
    heldEntries: 0,
    overtimeLimitDays: 0,
    refs: { regular: [], overtime: [], nightOvertime: [], restDay: [] },
  };
  const byDate = new Map<string, WorkedStretch[]>();
  for (const s of input.stretches) {
    if (s.date > period.end) continue;
    if (s.flags.some((f) => OPEN_FLAGS.has(f))) {
      if (s.date >= period.start) out.heldEntries += 1;
      continue;
    }
    if (!s.inAt || !s.outAt || !Number.isInteger(s.workedMinutes) || s.workedMinutes <= 0) continue;
    const day = byDate.get(s.date) ?? [];
    day.push(s);
    byDate.set(s.date, day);
  }
  const hour = 60;
  let week = "";
  let weekRegular = 0;
  let weekRamadanDays = 0;
  for (const date of [...byDate.keys()].sort()) {
    const paid = date >= period.start;
    const monday = mondayOf(date);
    if (monday !== week) {
      week = monday;
      weekRegular = 0;
      weekRamadanDays = 0;
    }
    const day = byDate.get(date)!.sort((x, y) => x.inAt!.localeCompare(y.inAt!));
    if (rule.restDays.includes(weekdayOf(date)) || rule.holidays.includes(date)) {
      if (!paid) continue;
      for (const s of day) {
        out.restDayMinutes += s.workedMinutes;
        out.refs.restDay.push(s.ref);
      }
      out.restDayDates.push(date);
      continue;
    }
    const ramadan = inRanges(date, rule.ramadanPeriods);
    if (ramadan) weekRamadanDays += 1;
    const dayLimit = Math.max(
      0,
      (rule.dailyHours - (ramadan ? rule.ramadanReductionHours : 0)) * hour,
    );
    const weekLimit = Math.max(
      0,
      rule.weeklyHours * hour - weekRamadanDays * rule.ramadanReductionHours * hour,
    );
    let dayRegular = 0;
    let dayOvertime = 0;
    for (const s of day) {
      const room = Math.max(0, Math.min(dayLimit - dayRegular, weekLimit - weekRegular));
      const regular = Math.min(s.workedMinutes, room);
      const overtime = s.workedMinutes - regular;
      dayRegular += regular;
      weekRegular += regular;
      if (!paid) continue;
      if (regular > 0) {
        out.regularMinutes += regular;
        out.refs.regular.push(s.ref);
      }
      if (overtime > 0) {
        const night = nightMinutes(localMinute(s.inAt!, timeZone) + regular, overtime);
        out.nightOvertimeMinutes += night;
        out.overtimeMinutes += overtime - night;
        if (overtime - night > 0) out.refs.overtime.push(s.ref);
        if (night > 0) out.refs.nightOvertime.push(s.ref);
        dayOvertime += overtime;
      }
    }
    if (paid && dayOvertime > DAILY_OVERTIME_LIMIT_MINUTES) out.overtimeLimitDays += 1;
  }
  return out;
}

// --- payslip lines -----------------------------------------------------------------------------------

export interface HourlyLine {
  kind: "hours" | "overtime";
  label: string;
  /** Hours, to two decimals. */
  quantity: number;
  /** Per hour, premium included. */
  rateMinor: number;
  amountMinor: number;
  refs: string[];
}

const hoursOf = (minutes: number) => Math.round((minutes * 100) / 60) / 100;
const percent = (bps: number) => `${bps / 100}%`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The payslip lines and warnings for a breakdown at `rateMinor` an hour. */
export function hourlyPayLines(
  b: HoursBreakdown,
  rateMinor: number,
  rule: HoursRule,
): { lines: HourlyLine[]; warnings: string[] } {
  if (!Number.isSafeInteger(rateMinor) || rateMinor < 0)
    throw new Error("The hourly rate must be whole minor units");
  const lines: HourlyLine[] = [];
  const add = (
    kind: HourlyLine["kind"],
    label: string,
    minutes: number,
    premiumBps: number,
    refs: string[],
  ) => {
    if (minutes <= 0) return;
    lines.push({
      kind,
      label,
      quantity: hoursOf(minutes),
      rateMinor: mulDivRound(rateMinor, 10_000 + premiumBps, 10_000),
      amountMinor: mulDivRound(minutes, rateMinor * (10_000 + premiumBps), 60 * 10_000),
      refs: [...new Set(refs)],
    });
  };
  add("hours", "Hours worked", b.regularMinutes, 0, b.refs.regular);
  add(
    "overtime",
    `Overtime (+${percent(rule.overtimePremiumBps)})`,
    b.overtimeMinutes,
    rule.overtimePremiumBps,
    b.refs.overtime,
  );
  add(
    "overtime",
    `Night overtime, 10 pm to 4 am (+${percent(rule.nightOvertimePremiumBps)})`,
    b.nightOvertimeMinutes,
    rule.nightOvertimePremiumBps,
    b.refs.nightOvertime,
  );
  if (rule.restDayRule === "premium")
    add(
      "hours",
      `Rest day and public holiday hours (+${percent(rule.restDayPremiumBps)})`,
      b.restDayMinutes,
      rule.restDayPremiumBps,
      b.refs.restDay,
    );
  else
    add(
      "hours",
      "Rest day and public holiday hours (substitute rest day owed)",
      b.restDayMinutes,
      0,
      b.refs.restDay,
    );
  const warnings: string[] = [];
  if (b.heldEntries > 0)
    warnings.push(
      `${plural(b.heldEntries, "timesheet entry", "timesheet entries")} still open — not paid yet`,
    );
  if (rule.restDayRule === "substitute" && b.restDayDates.length > 0)
    warnings.push(
      `${plural(b.restDayDates.length, "substitute rest day", "substitute rest days")} owed for work on a rest day or public holiday`,
    );
  if (b.overtimeLimitDays > 0)
    warnings.push(
      `More than 2 hours of overtime on ${plural(b.overtimeLimitDays, "day", "days")} — check it was agreed`,
    );
  return { lines, warnings };
}
