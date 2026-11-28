/**
 * The demo cast's names in the script of every page that writes names in its own script (CTO
 * ruling 4 of landing round 5, 28 Nov 2026; ui.md rule digest: "an Arabic page is Arabic
 * throughout"). The cast is the fictional athletes of the player cards and the product pictures
 * (`CAST` in `content/docs/land/home.ts`, first names only).
 *
 * - Arabic, Persian, Urdu, Russian, Simplified Chinese, Hindi, Bengali and Malayalam pages write a
 *   name in their own script, from this catalogue. Each language's dictionary carries the name as its
 *   entry (Arabic and Russian in `content/ar`, `content/ru`; the others in `public/i18n/<code>.json`)
 *   and `scripts/land-round5.test.mjs` fails when an entry drifts from the catalogue.
 * - German, French, Spanish, Brazilian Portuguese, Turkish and Filipino pages keep the original
 *   name, untranslated (a dictionary entry, where one exists, is the name itself).
 *
 * Names only: no words live here. Plain data with no app imports.
 */

/** The languages that write a name in their own script. */
export type NameScriptLocale = "ar" | "fa" | "ur" | "ru" | "zh-hans" | "hi" | "bn" | "ml";

/** The Unicode script each of them writes a name in. */
export const NAME_SCRIPT: Readonly<Record<NameScriptLocale, string>> = {
  ar: "Arabic",
  fa: "Arabic",
  ur: "Arabic",
  ru: "Cyrillic",
  "zh-hans": "Han",
  hi: "Devanagari",
  bn: "Bengali",
  ml: "Malayalam",
};

/** The languages that keep the original (Latin) name. */
export const ORIGINAL_NAME_LOCALES: readonly string[] = [
  "en",
  "de",
  "fr",
  "es",
  "pt-br",
  "tr",
  "fil",
];

/** Each cast name, as written in each script-writing language. */
export const DEMO_NAMES: Readonly<Record<string, Readonly<Record<NameScriptLocale, string>>>> = {
  Zayd: {
    ar: "زيد",
    fa: "زید",
    ur: "زید",
    ru: "Зайд",
    "zh-hans": "扎伊德",
    hi: "ज़ैद",
    bn: "জায়েদ",
    ml: "സായിദ്",
  },
  Noura: {
    ar: "نورة",
    fa: "نورا",
    ur: "نورا",
    ru: "Нура",
    "zh-hans": "努拉",
    hi: "नूरा",
    bn: "নূরা",
    ml: "നൂറ",
  },
  Adam: {
    ar: "آدم",
    fa: "آدم",
    ur: "آدم",
    ru: "Адам",
    "zh-hans": "亚当",
    hi: "आदम",
    bn: "আদম",
    ml: "ആദം",
  },
  Layla: {
    ar: "ليلى",
    fa: "لیلا",
    ur: "لیلیٰ",
    ru: "Лейла",
    "zh-hans": "莱拉",
    hi: "लैला",
    bn: "লায়লা",
    ml: "ലൈല",
  },
  Omar: {
    ar: "عمر",
    fa: "عمر",
    ur: "عمر",
    ru: "Омар",
    "zh-hans": "奥马尔",
    hi: "उमर",
    bn: "ওমর",
    ml: "ഉമർ",
  },
  Sofia: {
    ar: "صوفيا",
    fa: "سوفیا",
    ur: "صوفیہ",
    ru: "София",
    "zh-hans": "索菲亚",
    hi: "सोफ़िया",
    bn: "সোফিয়া",
    ml: "സോഫിയ",
  },
  Lina: {
    ar: "لينا",
    fa: "لینا",
    ur: "لینا",
    ru: "Лина",
    "zh-hans": "莉娜",
    hi: "लीना",
    bn: "লিনা",
    ml: "ലിന",
  },
  Idris: {
    ar: "إدريس",
    fa: "ادریس",
    ur: "ادریس",
    ru: "Идрис",
    "zh-hans": "伊德里斯",
    hi: "इदरीस",
    bn: "ইদ্রিস",
    ml: "ഇദ്രീസ്",
  },
  Maya: {
    ar: "مايا",
    fa: "مایا",
    ur: "مایا",
    ru: "Майя",
    "zh-hans": "玛雅",
    hi: "माया",
    bn: "মায়া",
    ml: "മായ",
  },
  Hana: {
    ar: "هناء",
    fa: "هانا",
    ur: "ہانا",
    ru: "Хана",
    "zh-hans": "哈娜",
    hi: "हाना",
    bn: "হানা",
    ml: "ഹാന",
  },
};
