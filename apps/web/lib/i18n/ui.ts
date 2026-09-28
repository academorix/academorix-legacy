import type { Locale } from "./locale";

/**
 * The handful of landing chrome strings that are not CMS content (skip link, language switch,
 * translation notice). Everything editorial comes from Sanity; product UI strings live in
 * `@academorix/i18n`.
 */
const UI = {
  en: {
    skipToContent: "Skip to content",
    home: "Academorix home",
    switchTo: "العربية",
    switchToLabel: "اقرأ هذه الصفحة بالعربية",
    pendingTitle: "Translation pending",
    pendingBody: "Parts of this page are still in English.",
    tagline:
      "The operating system for sports academies. Schedules, squads, attendance, progress, safeguarding and payments, for every sport and every branch.",
    motto: "Train · Learn · Compete · Belong",
    rights: "All rights reserved.",
    language: "Language",
    footer: "Footer",
  },
  ar: {
    skipToContent: "انتقل إلى المحتوى",
    home: "الصفحة الرئيسية لأكاديموركس",
    switchTo: "English",
    switchToLabel: "Read this page in English",
    pendingTitle: "الترجمة قيد الإعداد",
    pendingBody: "بعض أجزاء هذه الصفحة ما زالت بالإنجليزية إلى أن تكتمل ترجمتها العربية.",
    tagline:
      "نظام التشغيل للأكاديميات الرياضية. الجداول والفرق والحضور والتقدّم والحماية والمدفوعات، لكل رياضة وكل فرع.",
    motto: "تدرّب · تعلّم · نافس · انتمِ",
    rights: "جميع الحقوق محفوظة.",
    language: "اللغة",
    footer: "تذييل الصفحة",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type UiStrings = (typeof UI)[Locale];

export function ui(locale: Locale): UiStrings {
  return UI[locale];
}
