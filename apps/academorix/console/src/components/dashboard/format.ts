import type { EventKind, SportKey, TenantSport } from "@academorix/domain";
import { terminology } from "@academorix/domain";

/*
 * Re-export the preference-driven formatters (spec 051 D4) from ./datetime,
 * and keep the sport-agnostic utilities here.
 */
export {
  configureFormats,
  formatDate,
  formatDateIn,
  formatShortDate,
  formatWeekday,
  formatTime,
  formatTimeRange,
  formatMonth,
  formatMonthYear,
  formatNumber,
  formatBps,
  formatDateTime,
  formatInZone,
  formatDayRange,
  formatZoneName,
  setFormatLocale,
  type FormatOptions,
} from "./datetime";

/** Whole percent, or an em dash when nothing has been recorded yet. */
export function percent(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : `${value}%`;
}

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
  /** The UI translator, for the kinds the registry has no word for. */
  tr?: (key: "console.events.trial" | "console.events.privateSession") => string,
): string {
  const t = terminology(sportKey, overlay);
  switch (kind) {
    case "match":
      return t.event;
    case "training":
      return t.training;
    case "trial":
      return tr ? tr("console.events.trial") : "Trial";
    case "private_session":
      return tr ? tr("console.events.privateSession") : "Private session";
  }
}
