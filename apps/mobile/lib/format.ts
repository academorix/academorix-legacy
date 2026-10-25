import { createI18n, type Digits } from "@academorix/i18n";
import {
  ACADEMORIX_CATALOGS,
  ACADEMORIX_LOCALES,
  type AcademorixLocale,
  type AcademorixMessageKey,
} from "@academorix/i18n/definitions";

/*
 * Date / time / relative helpers shared by the screens. They are plain functions (no hook), so
 * they read the app language from a module-level binding that `AppI18n` updates on every render
 * (`bindFormatLocale`) — before any screen below it renders. English keeps its en-GB ordering.
 */

interface Env {
  /** Intl tag for dates and numbers. */
  intl: string;
  t: (key: AcademorixMessageKey, values?: Record<string, string | number>) => string;
  /** The catalog language ("en", "ar", "ru"). */
  lang: string;
}

const envCache = new Map<string, Env>();

function makeEnv(locale: AcademorixLocale, digits: Digits): Env {
  const lang = ACADEMORIX_LOCALES.get(locale).catalog;
  const i18n = createI18n<AcademorixLocale, AcademorixMessageKey>({
    locales: ACADEMORIX_LOCALES,
    catalogs: ACADEMORIX_CATALOGS,
    locale,
    digits,
  });
  return {
    lang,
    intl: lang === "en" ? `en-GB-u-nu-${digits}` : `${lang}-u-nu-${digits}`,
    t: i18n.t as Env["t"],
  };
}

let env: Env = makeEnv(ACADEMORIX_LOCALES.defaultLocale, "latn");
let envKey = `${ACADEMORIX_LOCALES.defaultLocale}|latn`;

/** Called by `AppI18n` whenever the language or digits change. Idempotent and cheap. */
export function bindFormatLocale(locale: AcademorixLocale, digits: Digits): void {
  const key = `${locale}|${digits}`;
  if (key === envKey) return;
  let next = envCache.get(key);
  if (!next) envCache.set(key, (next = makeEnv(locale, digits)));
  env = next;
  envKey = key;
}

/*
 * Session times render in the academy's zone (MOB-029), the same zone the server writes into
 * notification text — a travelling parent or coach sees one start time everywhere. Undefined
 * (signed out, not loaded yet, or an unknown zone) falls back to the device zone.
 */
let zone: string | undefined;
const deviceZone = (): string | undefined => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};

/** Called by `TenantLabels` with the academy's zone (`GET /schedule/calendar`). */
export function bindFormatTimeZone(tz: string | null | undefined): void {
  if (!tz || tz === zone) {
    if (!tz) zone = undefined;
    return;
  }
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    zone = tz;
  } catch {
    zone = undefined;
  }
}

/** `{ timeZone }` for Intl when the academy zone is bound. */
const inZone = (): { timeZone?: string } => (zone ? { timeZone: zone } : {});

/** The academy zone's short name ("GMT+4") when it differs from the device's, else null. */
export function zoneLabel(at = new Date()): string | null {
  if (!zone || zone === deviceZone()) return null;
  const fmt = (timeZone?: string) =>
    new Intl.DateTimeFormat("en", { timeZone, hour: "2-digit", minute: "2-digit" }).format(at);
  if (fmt(zone) === fmt(undefined)) return null; // same offset right now
  const part = new Intl.DateTimeFormat(env.intl, { timeZone: zone, timeZoneName: "short" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName");
  return part?.value ?? zone;
}

/** The Intl tag of the app language ("en" → en-GB). */
export const intlLocale = (): string => env.intl;

/** Translate a catalog key with the bound language (for helpers that are not hooks). */
export const tr: Env["t"] = (key, values) => env.t(key, values);

/** A number in the app language's digits and separators. */
export function formatNumber(n: number, o?: Intl.NumberFormatOptions): string {
  return n.toLocaleString(env.intl, o);
}

/** YYYY-MM-DD of `d` in the academy zone (device zone when none is bound). */
export const localDayKey = (d: Date): string =>
  new Intl.DateTimeFormat("en-CA", {
    ...inZone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);

const sameDay = (a: Date, b: Date) => localDayKey(a) === localDayKey(b);

/** "Today", "Tomorrow", "Yesterday", else "Sat 27 Sep". */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return tr("mobile.format.today");
  if (sameDay(d, tomorrow)) return tr("mobile.format.tomorrow");
  if (sameDay(d, yesterday)) return tr("mobile.format.yesterday");
  return d.toLocaleDateString(env.intl, {
    ...inZone(),
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export function time(iso: string): string {
  return new Date(iso).toLocaleTimeString(env.intl, {
    ...inZone(),
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "17:00 – 18:30", plus the academy zone ("GMT+4") when the device is elsewhere. */
export function timeRange(startIso: string, endIso: string): string {
  const z = zoneLabel(new Date(startIso));
  return `${time(startIso)} – ${time(endIso)}${z ? ` (${z})` : ""}`;
}

export function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString(env.intl, {
    ...inZone(),
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/** Server-written copy holds raw `2026-10-28` dates; show them in the reader's format. */
export function localizeIsoDates(text: string): string {
  return text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => shortDate(d));
}

export function shortDate(isoDate: string): string {
  return new Date(isoDate.length === 10 ? `${isoDate}T12:00:00` : isoDate).toLocaleDateString(
    env.intl,
    { day: "numeric", month: "short", year: "numeric" },
  );
}

/** Weekday + day number for a calendar tile. */
export function dateTile(iso: string): { weekday: string; day: string; month: string } {
  const d = new Date(iso);
  return {
    weekday: d
      .toLocaleDateString(env.intl, { ...inZone(), weekday: "short" })
      .toLocaleUpperCase(env.lang),
    day: formatNumber(Number(localDayKey(d).slice(8)), { useGrouping: false }),
    month: d
      .toLocaleDateString(env.intl, { ...inZone(), month: "short" })
      .toLocaleUpperCase(env.lang),
  };
}

/** "22 Sep": day + month, no year. */
export function dayMonth(d: Date): string {
  return d.toLocaleDateString(env.intl, { day: "numeric", month: "short" });
}

/** "Sat 27 Sep": weekday + day + month. */
export function weekdayDayMonth(d: Date): string {
  return d.toLocaleDateString(env.intl, { weekday: "short", day: "numeric", month: "short" });
}

/** Any date / time in the app language (en keeps en-GB ordering). */
export function formatDate(d: Date | number, o: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(env.intl, o).format(d);
}

export function relativeFromNow(iso: string, now = new Date()): string {
  const mins = Math.round((new Date(iso).getTime() - now.getTime()) / 60_000);
  const abs = Math.abs(mins);
  if (abs < 1) return tr("mobile.format.justNow");
  const future = mins >= 0;
  if (abs < 60) {
    return tr(future ? "mobile.format.inMinutes" : "mobile.format.minutesAgo", {
      n: formatNumber(abs),
    });
  }
  if (abs < 1440) {
    return tr(future ? "mobile.format.inHours" : "mobile.format.hoursAgo", {
      n: formatNumber(Math.round(abs / 60)),
    });
  }
  return tr(future ? "mobile.format.inDays" : "mobile.format.daysAgo", {
    n: formatNumber(Math.round(abs / 1440)),
  });
}

export function greeting(now = new Date()): string {
  const h = now.getHours();
  return tr(
    h < 12
      ? "mobile.format.goodMorning"
      : h < 18
        ? "mobile.format.goodAfternoon"
        : "mobile.format.goodEvening",
  );
}
