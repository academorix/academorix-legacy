import { defineLocales, type LocaleDefinition } from "../src/core/define-locales";

/*
 * Academorix's locale list — the *definitions* the core's factories take. The catalogues are in
 * `./index.ts`; this file imports none, so a client that loads one catalogue at a time (the phone,
 * `apps/mobile/lib/catalogs.ts`) reads the list without pulling in all fifteen.
 * English is the source catalog; `locales/ar.json` is the reviewable Arabic and the other thirteen are the languages of
 * LANGUAGES-15.md (plural forms per CLDR, see `core/plural-rules.ts`). A language that lacks a key shows the English
 * text for that key, never an empty string. `en-XA` / `ar-XB`
 * are QA pseudo-locales (accented + padded English; English laid out right-to-left), hidden
 * from production pickers. Western digits everywhere by default; Arabic-Indic is a per-person
 * setting (pending the owner's confirmation).
 */
/*
 * Who has read each catalogue (CTO rulings of 29 Nov 2026). Legal and consent text fails closed: a
 * catalogue shows its own words for it only when `review` is "native" and says who signed it off;
 * any other catalogue, with "machine" or nothing recorded, shows the approved English for every
 * key of `check.config.json` `legalTexts` (`legalTextWords`). Ordinary UI keys keep their
 * translations whatever the mark.
 */
/**
 * Machine-translated, native review pending (CTO ruling of 29 Nov 2026: German, Turkish, Persian and
 * Filipino are full targets of the catalogue check). Legal and consent texts stay in their approved
 * language in these catalogues until counsel or a native reader signs them off
 * (`check.config.json` `legalTexts`).
 */
const MACHINE_REVIEW_NOTE =
  "Machine-translated, native review pending (CTO ruling 29 Nov 2026). Legal and consent texts show the approved language until counsel or a native reader signs them off.";
/**
 * The languages translated before the review mark existed, with no native review on record (CTO
 * ruling of 29 Nov 2026, fail closed): their legal and consent texts show English until a native
 * reader signs them off; the review waits in the owner's queue.
 */
const PENDING_REVIEW_NOTE =
  "Legal and consent texts: machine, native review pending (owner queue; CTO ruling 29 Nov 2026). They show the approved language until a native reader signs them off; other texts keep their translations.";

export const ACADEMORIX_LOCALE_DEFINITIONS = {
  en: {
    label: "English",
    nativeLabel: "English",
    review: "native",
    reviewNote: "The source catalogue: the approved language of legal and consent text.",
  },
  ar: {
    label: "Arabic",
    nativeLabel: "العربية",
    review: "native",
    reviewNote:
      "Owner-approved legal bundle v1.0.x: the Arabic legal and consent texts are the owner-approved ones, shown in Arabic.",
  },
  // The "Beta" mark is gone from every language (owner, 2026-11-19); `beta` stays in the core for a future language.
  hi: { label: "Hindi", nativeLabel: "हिन्दी", review: "machine", reviewNote: PENDING_REVIEW_NOTE },
  ur: { label: "Urdu", nativeLabel: "اردو", review: "machine", reviewNote: PENDING_REVIEW_NOTE },
  bn: { label: "Bengali", nativeLabel: "বাংলা", review: "machine", reviewNote: PENDING_REVIEW_NOTE },
  ml: {
    label: "Malayalam",
    nativeLabel: "മലയാളം",
    review: "machine",
    reviewNote: PENDING_REVIEW_NOTE,
  },
  fil: {
    label: "Filipino",
    nativeLabel: "Filipino",
    review: "machine",
    reviewNote: MACHINE_REVIEW_NOTE,
  },
  fa: {
    label: "Persian",
    nativeLabel: "فارسی",
    review: "machine",
    reviewNote: MACHINE_REVIEW_NOTE,
  },
  ru: {
    label: "Russian",
    nativeLabel: "Русский",
    review: "machine",
    reviewNote: PENDING_REVIEW_NOTE,
  },
  "zh-Hans": {
    label: "Chinese (Simplified)",
    nativeLabel: "简体中文",
    review: "machine",
    reviewNote: PENDING_REVIEW_NOTE,
  },
  fr: {
    label: "French",
    nativeLabel: "Français",
    review: "machine",
    reviewNote: PENDING_REVIEW_NOTE,
  },
  es: {
    label: "Spanish",
    nativeLabel: "Español",
    review: "machine",
    reviewNote: PENDING_REVIEW_NOTE,
  },
  "pt-BR": {
    label: "Portuguese (Brazil)",
    nativeLabel: "Português",
    review: "machine",
    reviewNote: PENDING_REVIEW_NOTE,
  },
  de: {
    label: "German",
    nativeLabel: "Deutsch",
    review: "machine",
    reviewNote: MACHINE_REVIEW_NOTE,
  },
  tr: {
    label: "Turkish",
    nativeLabel: "Türkçe",
    review: "machine",
    reviewNote: MACHINE_REVIEW_NOTE,
  },
  "en-XA": {
    label: "Pseudo (accented)",
    nativeLabel: "[Þšéûðö]",
    catalog: "en",
    pseudo: "accent",
    qa: true,
  },
  "ar-XB": {
    label: "Pseudo (RTL)",
    nativeLabel: "Pseudo RTL",
    catalog: "en",
    pseudo: "bidi",
    qa: true,
  },
} satisfies Readonly<Record<string, LocaleDefinition>>;

export const ACADEMORIX_LOCALES = defineLocales(ACADEMORIX_LOCALE_DEFINITIONS, {
  defaultLocale: "en",
});

export type AcademorixLocale = (typeof ACADEMORIX_LOCALES.codes)[number];
