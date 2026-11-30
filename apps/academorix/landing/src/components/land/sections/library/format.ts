import { intlTag, type Locale } from "@/src/functions/i18n/locale.function";

const DATE_LOCALE: Partial<Record<Locale, string>> = {
  en: "en-GB",
  ar: "ar-u-nu-latn",
  ru: "ru-RU",
};

/** A calendar date for display: "29 September 2026" / "29 سبتمبر 2026" / "29 сентября 2026 г." (Western digits). */
export function formatDate(iso: string, locale: Locale): string {
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(DATE_LOCALE[locale] ?? intlTag(locale), {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: iso.length === 10 ? "UTC" : "Asia/Dubai",
  }).format(date);
}
