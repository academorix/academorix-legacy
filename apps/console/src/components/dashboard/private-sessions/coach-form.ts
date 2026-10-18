import type { PrivateCoachView } from "@academorix/api";
import {
  availabilityProblems,
  currencyExponent,
  type Money,
  type WeeklyWindow,
} from "@academorix/domain";

/*
 * The coach availability editor's form model: weekly windows (branch-local "HH:MM") and the
 * hourly rate as typed in major units. Validation reuses the domain rule the server applies.
 */

export interface CoachForm {
  windows: WeeklyWindow[];
  /** As typed ("120.5"), so a decimal point can be typed; converted to minor units on save. */
  rate: string;
}

const byDayThenStart = (a: WeeklyWindow, b: WeeklyWindow) =>
  a.weekday - b.weekday || a.from.localeCompare(b.from);

export function coachForm(coach: Pick<PrivateCoachView, "availability" | "hourlyRate">): CoachForm {
  const { amountMinor, currency } = coach.hourlyRate;
  return {
    windows: coach.availability
      .map(({ weekday, from, to }) => ({ weekday, from, to }))
      .sort(byDayThenStart),
    rate: String(amountMinor / 10 ** currencyExponent(currency)),
  };
}

const toHHMM = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** A new hour on `weekday`, after the day's last window (16:00 on an empty day), ≤ 23:59. */
export function nextWindow(windows: readonly WeeklyWindow[], weekday: number): WeeklyWindow {
  const ends = windows.filter((w) => w.weekday === weekday).map((w) => minutesOf(w.to));
  const from = Math.min(ends.length ? Math.max(...ends) : 16 * 60, 23 * 60);
  return { weekday, from: toHHMM(from), to: toHHMM(Math.min(from + 60, 23 * 60 + 59)) };
}

/** Rate in minor units, or null when it isn't a number ≥ 0. */
export function rateMinor(rate: string, currency: string): number | null {
  const n = Number(rate.trim());
  if (rate.trim() === "" || !Number.isFinite(n) || n < 0) return null;
  const minor = Math.round(n * 10 ** currencyExponent(currency));
  return Number.isSafeInteger(minor) ? minor : null;
}

export function coachFormProblems(form: CoachForm, currency: string) {
  return {
    windows: availabilityProblems(form.windows).length > 0,
    rate: rateMinor(form.rate, currency) === null,
  };
}

/** The `savePrivateCoach` payload (without staff id / key); call only when there are no problems. */
export function coachSaveInput(
  form: CoachForm,
  currency: string,
): { availability: WeeklyWindow[]; hourlyRate: Money } {
  return {
    availability: [...form.windows].sort(byDayThenStart),
    hourlyRate: { amountMinor: rateMinor(form.rate, currency) ?? 0, currency },
  };
}

export const sameCoachForm = (a: CoachForm, b: CoachForm) =>
  a.rate.trim() === b.rate.trim() &&
  JSON.stringify([...a.windows].sort(byDayThenStart)) ===
    JSON.stringify([...b.windows].sort(byDayThenStart));
