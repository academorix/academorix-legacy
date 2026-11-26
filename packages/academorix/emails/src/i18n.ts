/**
 * Email languages: the fifteen of LANGUAGES-15.md. A template's copy table must have English; every other
 * language is optional and a missing one reads English (per table, never empty), so a language can be
 * filled template by template. `rtl` (see `isRtl`) turns the frame right-to-left for ar, ur and fa.
 * Values that arrive in props (names, amounts, dates) are already formatted by the caller: templates
 * never format.
 */
export type EmailLocale =
  | "en"
  | "ar"
  | "hi"
  | "ur"
  | "bn"
  | "ml"
  | "fil"
  | "fa"
  | "ru"
  | "zh-Hans"
  | "fr"
  | "es"
  | "pt-BR"
  | "de"
  | "tr";

export const EMAIL_LOCALES = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
] as const satisfies readonly EmailLocale[];

/** The languages written right to left. */
export const isRtl = (locale: EmailLocale | undefined): boolean =>
  locale === "ar" || locale === "ur" || locale === "fa";

/** Any language tag → a locale we write in (`ar-SA` → `ar`, `zh-CN` → `zh-Hans`, `tl` → `fil`, unknown → `en`). */
export function emailLocale(tag: string | null | undefined): EmailLocale {
  const lower = tag?.toLowerCase().replace("_", "-");
  if (!lower) return "en";
  if (lower.startsWith("zh")) return "zh-Hans";
  if (lower.startsWith("pt")) return "pt-BR";
  if (lower.startsWith("tl") || lower.startsWith("fil")) return "fil";
  return EMAIL_LOCALES.find((l) => l !== "zh-Hans" && l !== "pt-BR" && lower.startsWith(l)) ?? "en";
}

/** Copy for every language that has it; English is required and is what the others show until they exist. */
export type EmailCopy<T> = { en: T } & Partial<Record<EmailLocale, T>>;

/** `copy(locale)` picks one language's copy, English when that language has none. */
export function bilingual<T>(table: EmailCopy<T>): (locale?: EmailLocale) => T {
  return (locale = "en") => table[locale] ?? table.en;
}

/** #65: who an account mail names in its subject and title — the framing academy, else Academorix. */
export const senderOf = (p: { academy?: { name: string } | null }) =>
  p.academy?.name?.trim() || "Academorix";

/** The frame's own words (header, footer). */
export const frameCopy = bilingual({
  en: {
    settingsReason: "You're getting this because of your notification settings.",
    manage: "Manage notifications",
    // The signature: these words, then the Academorix mark ("Sent for Elite by ACADEMORIX").
    sentFor: (academy: string) => `Sent for ${academy} by`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — the operating system for sports academies.",
    privacy: "Privacy",
    privacyUrl: "https://academorix.com/legal/privacy",
    // The header name beside the app icon in Academorix's own mail.
    name: "Academorix",
    // One small line under the button, then the link's host and path (never the button's words).
    buttonFallback: "Button not working? Open",
    linkWord: "the link",
  },
  ar: {
    settingsReason: "تصلك هذه الرسالة بسبب إعدادات الإشعارات لديك.",
    manage: "إدارة الإشعارات",
    sentFor: (academy: string) => `أُرسلت نيابةً عن ${academy} عبر`,
    // Arabic name spelling is the brand kit's working draft (ARABIC-REVIEW.md).
    mark: "أكاديموريكس",
    platformLine: "Academorix — نظام تشغيل الأكاديميات الرياضية.",
    privacy: "الخصوصية",
    privacyUrl: "https://academorix.com/ar/legal/privacy",
    name: "أكاديموريكس",
    buttonFallback: "الزر لا يعمل؟ افتح",
    linkWord: "الرابط",
  },
  ru: {
    settingsReason: "Вы получили это письмо согласно настройкам уведомлений.",
    manage: "Настроить уведомления",
    sentFor: (academy: string) => `Отправлено для ${academy} через`,
    mark: "ACADEMORIX",
    platformLine: "Academorix — операционная система для спортивных академий.",
    privacy: "Конфиденциальность",
    privacyUrl: "https://academorix.com/legal/privacy",
    name: "Academorix",
    buttonFallback: "Кнопка не работает? Откройте",
    linkWord: "ссылку",
  },
});
