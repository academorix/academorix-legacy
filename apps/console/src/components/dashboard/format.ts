import type { EventKind, SportKey, TenantSport } from "@academorix/domain";
import { terminology } from "@academorix/domain";

/** Whole percent, or an em dash when nothing has been recorded yet. */
export function percent(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : `${value}%`;
}

const dateFmt = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });
const shortDateFmt = new Intl.DateTimeFormat("en", { day: "numeric", month: "short" });
const weekdayFmt = new Intl.DateTimeFormat("en", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const timeFmt = new Intl.DateTimeFormat("en", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const monthFmt = new Intl.DateTimeFormat("en", { month: "short" });
const monthYearFmt = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" });

/** `IsoDate` (YYYY-MM-DD) as a calendar date (time-zone safe); a full ISO timestamp as-is. */
const fromIsoDate = (d: string) => (d.length > 10 ? new Date(d) : new Date(`${d}T12:00:00`));

export const formatDate = (d: string) => dateFmt.format(fromIsoDate(d));
export const formatShortDate = (d: string) => shortDateFmt.format(fromIsoDate(d));
export const formatWeekday = (d: Date) => weekdayFmt.format(d);
export const formatTime = (iso: string) => timeFmt.format(new Date(iso));
export const formatTimeRange = (from: string, to: string) =>
  `${formatTime(from)}–${formatTime(to)}`;
/** `YYYY-MM` → "Sep". */
export const formatMonth = (ym: string) => monthFmt.format(fromIsoDate(`${ym}-15`));
export const formatMonthYear = (ym: string) => monthYearFmt.format(fromIsoDate(`${ym}-15`));

/** Local calendar key (YYYY-MM-DD) for grouping events by day. */
export function dayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Monday 00:00 (local) of the week containing `d`. */
export function startOfWeek(d: Date): Date {
  const s = new Date(d);
  s.setHours(0, 0, 0, 0);
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  return s;
}

export function addDays(d: Date, days: number): Date {
  const n = new Date(d);
  n.setDate(n.getDate() + days);
  return n;
}

/**
 * The word a screen uses for an event, from the sport registry (and the tenant's
 * overlay) — "Match", "Meet", "Swim session" … never a hard-coded sport branch.
 */
export function eventKindLabel(
  kind: EventKind,
  sportKey: SportKey,
  overlay?: readonly TenantSport[],
): string {
  const t = terminology(sportKey, overlay);
  switch (kind) {
    case "match":
      return t.event;
    case "training":
      return t.training;
    case "trial":
      return "Trial";
    case "private_session":
      return "Private session";
  }
}
