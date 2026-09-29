import type { Locale } from "@/lib/i18n/locale";

/** A calendar date for display: "29 September 2026" / "29 سبتمبر 2026" (Western digits). */
export function formatDate(iso: string, locale: Locale): string {
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: iso.length === 10 ? "UTC" : "Asia/Dubai",
  }).format(date);
}
