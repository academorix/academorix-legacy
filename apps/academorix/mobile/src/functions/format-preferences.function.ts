/*
 * The member's own number and date choices (`locale.numberFormat`, `locale.dateFormat`), pure so it is
 * tested without React Native. The server stores the choice; the phone applies it in `src/functions/format.function.ts`
 * (`formatNumber`, `shortDate`). An unknown or missing value is "locale": the app language's own
 * habit, as before the choice existed (F2: a choice that changed nothing).
 */

export type DateFormatPref = "locale" | "dmy" | "mdy" | "ymd" | "d-mon-y";
export type NumberFormatPref = "locale" | "comma-dot" | "dot-comma" | "space-comma";

export interface FormatPrefs {
  dateFormat: DateFormatPref;
  numberFormat: NumberFormatPref;
}

export const DEFAULT_FORMAT_PREFS: FormatPrefs = { dateFormat: "locale", numberFormat: "locale" };

const DATE_PREFS: readonly DateFormatPref[] = ["locale", "dmy", "mdy", "ymd", "d-mon-y"];
const NUMBER_PREFS: readonly NumberFormatPref[] = [
  "locale",
  "comma-dot",
  "dot-comma",
  "space-comma",
];

/** The two settings' stored values as a safe pair; anything unknown reads as "locale". */
export function normalisePrefs(raw: { dateFormat?: unknown; numberFormat?: unknown }): FormatPrefs {
  const d = DATE_PREFS.find((x) => x === raw.dateFormat);
  const n = NUMBER_PREFS.find((x) => x === raw.numberFormat);
  return { dateFormat: d ?? "locale", numberFormat: n ?? "locale" };
}

/** A stable string for comparing two pairs (bind only on change). */
export const prefsKey = (p: FormatPrefs): string => `${p.dateFormat}|${p.numberFormat}`;

/** The Intl tag the number choice stands for: 1,234.5 · 1.234,5 · 1 234,5. The digits stay the member's. */
export function numberIntl(pref: NumberFormatPref, baseIntl: string): string {
  if (pref === "locale") return baseIntl;
  const nu = /-u-nu-([a-z0-9]+)$/i.exec(baseIntl)?.[1] ?? "latn";
  const base = pref === "comma-dot" ? "en-US" : pref === "dot-comma" ? "de-DE" : "fr-FR";
  return `${base}-u-nu-${nu}`;
}

/**
 * A calendar date as the member chose it ("31/12/2026", "12/31/2026", "2026-12-31", "31 Dec 2026"), or
 * null for "locale" (the caller keeps the language's own form). The words and digits follow the app
 * language (`intl`). An invalid date is null as well, so the caller never throws.
 */
export function dateByPref(date: Date, pref: DateFormatPref, intl: string): string | null {
  if (pref === "locale") return null;
  // An invalid date (a bad value from the server) must not throw out of a screen: the caller falls back.
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat(intl, {
    day: pref === "d-mon-y" ? "numeric" : "2-digit",
    month: pref === "d-mon-y" ? "short" : "2-digit",
    year: "numeric",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const d = get("day");
  const m = get("month");
  const y = get("year");
  if (pref === "dmy") return `${d}/${m}/${y}`;
  if (pref === "mdy") return `${m}/${d}/${y}`;
  if (pref === "ymd") return `${y}-${m}-${d}`;
  return `${d} ${m} ${y}`;
}
