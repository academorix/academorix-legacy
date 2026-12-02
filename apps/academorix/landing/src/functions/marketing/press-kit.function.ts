/**
 * The press kit's numbers as words (ACA-2340): a ZIP's size in decimal megabytes, how many files it
 * holds and the kit's date, read from the generated `press-files.ts` (never typed in content). The
 * content carries templates (`"ZIP · {mb} MB"`, `"updated {date}"`) so each language words them
 * its own way; `pressValues` gives the values for one file in one locale.
 */
import type { Locale } from "@/src/functions/i18n/locale.function";

import { PRESS_FILES, PRESS_KIT_DATE, type PressFileKey } from "./press-files.function";

export { PRESS_FILES, PRESS_KIT_DATE, type PressFileKey };

/** Western digits in every locale (the dictionaries' voice); English dates read "15 Nov 2026". */
const numberLocale = (locale: Locale) => (locale === "en" ? "en-GB" : `${locale}-u-nu-latn`);

/** Bytes as decimal megabytes with one decimal: 1,830,170 → "1.8" ("1,8" in Russian). */
export function megabytes(bytes: number, locale: Locale): string {
  return new Intl.NumberFormat(numberLocale(locale), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(bytes / 1_000_000);
}

/** The kit's date for display: "15 Nov 2026", "15 نوفمبر 2026", "15 нояб. 2026 г.". */
export function kitDate(locale: Locale, iso: string = PRESS_KIT_DATE): string {
  return new Intl.DateTimeFormat(numberLocale(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

/** The `{mb}`, `{files}` and `{date}` values of a press template, for `file` (if any). */
export function pressValues(locale: Locale, file?: PressFileKey): Record<string, string> {
  const f = file ? PRESS_FILES[file] : undefined;
  return {
    date: kitDate(locale),
    ...(f ? { mb: megabytes(f.bytes, locale), files: String(f.files) } : {}),
  };
}
