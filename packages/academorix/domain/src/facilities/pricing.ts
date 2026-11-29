/**
 * Hire pricing: an hourly rate with optional peak windows (e.g. weekday evenings).
 * Integer minor units throughout; a quote splits the booking minute by minute into
 * off-peak and peak time, then rounds once per band — never per minute.
 */
import type { Iso } from "../core/ids";
import { localDateOf, localTimeOf } from "../scheduling/timezone";
import { clockMinutes, isClockTime, weekdayOf, WEEKDAY_LABEL, type DayOfWeek } from "./hours";

export interface PeakWindow {
  weekdays: readonly DayOfWeek[];
  /** Local `HH:mm`, inclusive. */
  from: string;
  /** Local `HH:mm`, exclusive (`24:00` allowed). */
  to: string;
}

export interface FacilityPricing {
  /** ISO 4217 — must match the branch's billing currency. */
  currency: string;
  /** Off-peak price per hour, minor units. */
  hourlyMinor: number;
  /** Peak price per hour; null = no peak pricing. */
  peakHourlyMinor: number | null;
  peak: readonly PeakWindow[];
  /** A refundable deposit taken with a hire (once for a recurring hire); absent or 0 = none. */
  depositMinor?: number;
}

export interface QuoteLine {
  band: "off_peak" | "peak";
  minutes: number;
  hourlyMinor: number;
  amountMinor: number;
}

export interface FacilityQuote {
  currency: string;
  lines: readonly QuoteLine[];
  minutes: number;
  /** Before tax — commerce adds VAT when the order is created. */
  totalMinor: number;
}

const MINUTE = 60_000;

export function validatePricing(p: FacilityPricing): string | null {
  if (!/^[A-Z]{3}$/.test(p.currency)) return "Currency must be a 3-letter code";
  if (!Number.isSafeInteger(p.hourlyMinor) || p.hourlyMinor < 0)
    return "The hourly rate must be a whole amount of at least 0";
  if (p.peakHourlyMinor !== null) {
    if (!Number.isSafeInteger(p.peakHourlyMinor) || p.peakHourlyMinor < 0)
      return "The peak rate must be a whole amount of at least 0";
    if (p.peak.length === 0) return "Add at least one peak window, or remove the peak rate";
  } else if (p.peak.length > 0) return "Peak windows need a peak rate";
  if (p.depositMinor !== undefined && (!Number.isSafeInteger(p.depositMinor) || p.depositMinor < 0))
    return "The deposit must be a whole amount of at least 0";

  for (const w of p.peak) {
    if (!w.weekdays.length) return "A peak window needs at least one day";
    if (!isClockTime(w.from) || !isClockTime(w.to) || w.from === "24:00")
      return "Peak windows use HH:mm times";
    if (clockMinutes(w.to) <= clockMinutes(w.from))
      return `Peak window ${w.from}–${w.to} must start before it ends`;
  }
  return null;
}

/** True when the local minute (weekday + minutes since midnight) is in a peak window. */
export function isPeak(p: FacilityPricing, weekday: DayOfWeek, minuteOfDay: number): boolean {
  if (p.peakHourlyMinor === null) return false;
  return p.peak.some(
    (w) =>
      w.weekdays.includes(weekday) &&
      clockMinutes(w.from) <= minuteOfDay &&
      minuteOfDay < clockMinutes(w.to),
  );
}

/** Price [start, end) in the academy's zone. */
export function quoteFacility(
  p: FacilityPricing,
  start: Iso,
  end: Iso,
  timeZone: string,
): FacilityQuote {
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  let off = 0;
  let peak = 0;
  // Walk in 15-minute steps where possible (bookings are slot-aligned), else per minute.
  const step = (e - s) % (15 * MINUTE) === 0 && s % (15 * MINUTE) === 0 ? 15 : 1;
  for (let t = s; t < e; t += step * MINUTE) {
    const iso = new Date(t).toISOString();
    const wd = weekdayOf(localDateOf(iso, timeZone));
    if (isPeak(p, wd, clockMinutes(localTimeOf(iso, timeZone)))) peak += step;
    else off += step;
  }
  const lines: QuoteLine[] = [];
  if (off)
    lines.push({
      band: "off_peak",
      minutes: off,
      hourlyMinor: p.hourlyMinor,
      amountMinor: Math.round((off * p.hourlyMinor) / 60),
    });
  if (peak)
    lines.push({
      band: "peak",
      minutes: peak,
      hourlyMinor: p.peakHourlyMinor ?? p.hourlyMinor,
      amountMinor: Math.round((peak * (p.peakHourlyMinor ?? p.hourlyMinor)) / 60),
    });
  return {
    currency: p.currency,
    lines,
    minutes: off + peak,
    totalMinor: lines.reduce((n, l) => n + l.amountMinor, 0),
  };
}

/** "Mon–Thu 17:00–21:00". */
export function describePeak(w: PeakWindow): string {
  const days = [...w.weekdays].sort();
  const contiguous = days.every((d, i) => i === 0 || d === days[i - 1]! + 1);
  const label =
    contiguous && days.length > 2
      ? `${WEEKDAY_LABEL[days[0]!]}–${WEEKDAY_LABEL[days[days.length - 1]!]}`
      : days.map((d) => WEEKDAY_LABEL[d]).join(", ");
  return `${label} ${w.from}–${w.to}`;
}

/** "1h 30m". */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
}
