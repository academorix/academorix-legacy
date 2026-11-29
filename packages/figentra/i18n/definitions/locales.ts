import { defineLocales } from "../src/core/define-locales";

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
/**
 * Machine-translated, native review pending (CTO ruling of 29 Nov 2026: German, Turkish, Persian and
 * Filipino are full targets of the catalogue check). Legal and consent texts stay in their approved
 * language in these catalogues until counsel or a native reader signs them off
 * (`check.config.json` `legalTexts`).
 */
const MACHINE_REVIEW_NOTE =
  "Machine-translated, native review pending (CTO ruling 29 Nov 2026). Legal and consent texts show the approved language until counsel or a native reader signs them off.";

export const ACADEMORIX_LOCALES = defineLocales(
  {
    en: { label: "English", nativeLabel: "English" },
    ar: { label: "Arabic", nativeLabel: "العربية" },
    // The "Beta" mark is gone from every language (owner, 2026-11-19); `beta` stays in the core for a future language.
    hi: { label: "Hindi", nativeLabel: "हिन्दी" },
    ur: { label: "Urdu", nativeLabel: "اردو" },
    bn: { label: "Bengali", nativeLabel: "বাংলা" },
    ml: { label: "Malayalam", nativeLabel: "മലയാളം" },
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
    ru: { label: "Russian", nativeLabel: "Русский" },
    "zh-Hans": { label: "Chinese (Simplified)", nativeLabel: "简体中文" },
    fr: { label: "French", nativeLabel: "Français" },
    es: { label: "Spanish", nativeLabel: "Español" },
    "pt-BR": { label: "Portuguese (Brazil)", nativeLabel: "Português" },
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
  },
  { defaultLocale: "en" },
);

export type AcademorixLocale = (typeof ACADEMORIX_LOCALES.codes)[number];
