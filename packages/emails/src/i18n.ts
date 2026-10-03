import { createContext, useContext } from "react";

/**
 * Email languages. Every template ships English and Arabic copy side by side; `locale: "ar"`
 * also turns the frame right-to-left. Values that arrive in props (names, amounts, dates) are
 * already formatted by the caller — templates never format.
 */
export type EmailLocale = "en" | "ar";

export const EMAIL_LOCALES = ["en", "ar"] as const satisfies readonly EmailLocale[];

/** Any language tag → a locale we write in (`ar-SA` → `ar`, unknown → `en`). */
export function emailLocale(tag: string | null | undefined): EmailLocale {
  return tag?.toLowerCase().startsWith("ar") ? "ar" : "en";
}

/** Copy for both languages; `copy(locale)` picks one. */
export function bilingual<T>(table: Record<EmailLocale, T>): (locale?: EmailLocale) => T {
  return (locale = "en") => table[locale];
}

/** The rendering locale, provided by `Layout` so body parts can align to the reading edge. */
export const LocaleContext = createContext<EmailLocale>("en");
export const useEmailLocale = () => useContext(LocaleContext);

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
    buttonFallback: "If the button doesn't work, copy this link into your browser:",
  },
  ar: {
    settingsReason: "تصلك هذه الرسالة بسبب إعدادات الإشعارات لديك.",
    manage: "إدارة الإشعارات",
    onBehalf: (academy: string) => `أرسلتها Academorix نيابةً عن ${academy}.`,
    poweredBy: "بتشغيل",
    platformLine: "Academorix — نظام تشغيل الأكاديميات الرياضية.",
    privacy: "الخصوصية",
    privacyUrl: "https://academorix.com/ar/legal/privacy",
    buttonFallback: "إن لم يعمل الزر، انسخ هذا الرابط والصقه في متصفحك:",
  },
});
