import { FRAME_WORDS_BETA } from "./words-15";

/**
 * Email languages: the fifteen of the academy sites and the console (owner, 16 Nov 2026), in the
 * owner's order. English, Arabic and Russian ship with every template's own copy side by side; the
 * twelve other languages are Beta until a native reader has read them, and their words come from
 * ONE table, `src/words-15.ts` (the frame and the one-time-code mail), which wave 9 (translation)
 * fills. Until a word is there the mail reads English in that language's direction: a template
 * that has not been translated never breaks, and its frame (`lang`, `dir`) is already right.
 *
 * Direction: Arabic, Urdu and Persian are right to left (`EMAIL_RTL`, `isRtl`). Digits stay Latin in
 * every language. Values that arrive in props (names, amounts, dates) are already formatted by
 * the caller (in the person's language, with Latin digits); templates never format.
 */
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
] as const;

/** Spelled out (not `typeof …[number]`): kept as a plain union for readers of the type. */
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

/** The languages every template writes by hand, side by side (the other twelve fall back to English). */
export type CoreEmailLocale = "en" | "ar" | "ru";

/** The twelve languages that join English, Arabic and Russian (Beta: not yet read by a native reader). */
export type NewEmailLocale = Exclude<EmailLocale, CoreEmailLocale>;

/** Right-to-left languages: the frame sets `dir="rtl"`, aligns to the right and mirrors the bars. */
export const EMAIL_RTL = ["ar", "ur", "fa"] as const satisfies readonly EmailLocale[];

export const isRtl = (locale: EmailLocale | undefined): boolean =>
  locale !== undefined && (EMAIL_RTL as readonly string[]).includes(locale);

/** Scripts whose headings are upright (no italic exists): everything but Latin and Cyrillic. */
const UPRIGHT = new Set<EmailLocale>(["ar", "ur", "fa", "hi", "bn", "ml", "zh-Hans"]);
export const hasItalic = (locale: EmailLocale | undefined): boolean =>
  locale === undefined || !UPRIGHT.has(locale);

/**
 * Any language tag → a locale we write in (`ar-SA` → `ar`, `ru-RU` → `ru`, `zh-CN` / `zh-TW` →
 * `zh-Hans`, `pt-PT` → `pt-BR`, `tl` → `fil`, unknown → `en`).
 */
export function emailLocale(tag: string | null | undefined): EmailLocale {
  const lower = tag?.toLowerCase().replaceAll("_", "-") ?? "";
  const base = lower.split("-")[0];
  switch (base) {
    case "ar":
    case "hi":
    case "ur":
    case "bn":
    case "ml":
    case "fa":
    case "ru":
    case "fr":
    case "es":
    case "de":
    case "tr":
      return base;
    case "fil":
    case "tl":
      return "fil";
    case "zh":
      return "zh-Hans";
    case "pt":
      return "pt-BR";
    default:
      return "en";
  }
}

/**
 * Copy for the languages a template writes by hand (English, Arabic, Russian), with room for any of
 * the other twelve; `copy(locale)` picks one and reads English where a language has none.
 */
export function bilingual<T>(
  table: Record<CoreEmailLocale, T> & Partial<Record<NewEmailLocale, T>>,
): (locale?: EmailLocale) => T {
  return (locale = "en") => (table as Partial<Record<EmailLocale, T>>)[locale] ?? table.en;
}

/**
 * Copy for the three languages written by hand, plus a table of the others (`words-15.ts`) that may
 * carry any of the words: a language's words over English's, so a half-translated language never
 * shows a hole (the same fallback as the sites' word catalogue). Use for the frame and any template
 * wave 9 translates.
 */
export function withBeta<T extends object>(
  core: Record<CoreEmailLocale, T>,
  beta: Partial<Record<NewEmailLocale, Partial<T>>>,
): (locale?: EmailLocale) => T {
  return (locale = "en") =>
    ({
      ...core.en,
      ...(beta as Partial<Record<EmailLocale, Partial<T>>>)[locale],
      ...(core as Partial<Record<EmailLocale, T>>)[locale],
    }) as T;
}

/** #65: who an account mail names in its subject and title — the framing academy, else Academorix. */
export const senderOf = (p: { academy?: { name: string } | null }) =>
  p.academy?.name?.trim() || "Academorix";

/** The words of the frame (header, footer) of every mail. */
export interface FrameWords {
  settingsReason: string;
  manage: string;
  /** The signature: these words, then the Academorix mark ("Sent for Elite by ACADEMORIX"). */
  sentFor: (academy: string) => string;
  mark: string;
  platformLine: string;
  privacy: string;
  privacyUrl: string;
  buttonFallback: string;
}

/** The frame's own words (header, footer): the three written here, the twelve others from `FRAME_WORDS_BETA` (`words-15.ts`). */
export const frameCopy = withBeta<FrameWords>(
  {
    en: {
      settingsReason: "You're getting this because of your notification settings.",
      manage: "Manage notifications",
      // The signature: these words, then the Academorix mark ("Sent for Elite by ACADEMORIX").
      sentFor: (academy: string) => `Sent for ${academy} by`,
      mark: "ACADEMORIX",
      platformLine: "Academorix — the operating system for sports academies.",
      privacy: "Privacy",
      privacyUrl: "https://academorix.com/legal/privacy",
      buttonFallback: "If the button doesn't work, use this link instead:",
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
      buttonFallback: "إن لم يعمل الزر، استخدم هذا الرابط بدلًا منه:",
    },
    ru: {
      settingsReason: "Вы получили это письмо согласно настройкам уведомлений.",
      manage: "Настроить уведомления",
      sentFor: (academy: string) => `Отправлено для ${academy} через`,
      mark: "ACADEMORIX",
      platformLine: "Academorix — операционная система для спортивных академий.",
      privacy: "Конфиденциальность",
      privacyUrl: "https://academorix.com/legal/privacy",
      buttonFallback: "Если кнопка не работает, воспользуйтесь этой ссылкой:",
    },
  },
  FRAME_WORDS_BETA,
);
