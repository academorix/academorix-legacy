/**
 * Email languages. Every template ships English, Arabic and Russian copy side by side;
 * `locale: "ar"` also turns the frame right-to-left. Values that arrive in props (names,
 * amounts, dates) are already formatted by the caller — templates never format.
 */
export type EmailLocale = "en" | "ar" | "ru";

export const EMAIL_LOCALES = ["en", "ar", "ru"] as const satisfies readonly EmailLocale[];

/** Any language tag → a locale we write in (`ar-SA` → `ar`, `ru-RU` → `ru`, unknown → `en`). */
export function emailLocale(tag: string | null | undefined): EmailLocale {
  const lower = tag?.toLowerCase();
  if (lower?.startsWith("ar")) return "ar";
  if (lower?.startsWith("ru")) return "ru";
  return "en";
}

/** Copy for both languages; `copy(locale)` picks one. */
export function bilingual<T>(table: Record<EmailLocale, T>): (locale?: EmailLocale) => T {
  return (locale = "en") => table[locale];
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
