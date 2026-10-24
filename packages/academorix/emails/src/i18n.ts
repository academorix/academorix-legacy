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
    onBehalf: (academy: string) => `Sent by Academorix on behalf of ${academy}.`,
    poweredBy: "Powered by",
    platformLine: "Academorix — the operating system for sports academies.",
    privacy: "Privacy",
    privacyUrl: "https://academorix.com/legal/privacy",
    buttonFallback: "If the button doesn't work, use this link instead:",
  },
  ar: {
    settingsReason: "تصلك هذه الرسالة بسبب إعدادات الإشعارات لديك.",
    manage: "إدارة الإشعارات",
    onBehalf: (academy: string) => `أرسلتها Academorix نيابةً عن ${academy}.`,
    poweredBy: "بتشغيل",
    platformLine: "Academorix — نظام تشغيل الأكاديميات الرياضية.",
    privacy: "الخصوصية",
    privacyUrl: "https://academorix.com/ar/legal/privacy",
    buttonFallback: "إن لم يعمل الزر، استخدم هذا الرابط بدلًا منه:",
  },
  ru: {
    settingsReason: "Вы получили это письмо согласно настройкам уведомлений.",
    manage: "Настроить уведомления",
    onBehalf: (academy: string) => `Отправлено Academorix от имени ${academy}.`,
    poweredBy: "При поддержке",
    platformLine: "Academorix — операционная система для спортивных академий.",
    privacy: "Конфиденциальность",
    privacyUrl: "https://academorix.com/legal/privacy",
    buttonFallback: "Если кнопка не работает, воспользуйтесь этой ссылкой:",
  },
});
