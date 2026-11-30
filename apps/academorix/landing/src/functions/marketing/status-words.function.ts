/**
 * The word of the "In review" chip: what the Android app says while the Google Play build waits for
 * its review (owner, 25 Nov 2026: Android is not live yet, never "Coming", never a store link).
 *
 * The word is content: `siteSettings.land.status.review`. Production reads the settings from Sanity,
 * where the field does not exist until the owner's next import, so this table answers in the three
 * written languages until then (a page that already has the field always wins). Every other language
 * reads the English word, which the page's own dictionary translates once the field exists.
 */
import type { Locale } from "@/src/functions/i18n/locale.function";

const IN_REVIEW: Readonly<Record<string, string>> = {
  en: "In review",
  ar: "قيد المراجعة",
  ru: "На проверке",
};

/** `fromContent` is `settings.land.status.review`; `locale` the page's language. */
export const inReviewWord = (fromContent: string | undefined, locale: Locale): string =>
  fromContent ?? IN_REVIEW[locale] ?? IN_REVIEW.en!;
