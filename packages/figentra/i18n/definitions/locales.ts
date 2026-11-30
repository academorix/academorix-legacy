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
export const ACADEMORIX_LOCALES = defineLocales(
  {
    en: { label: "English", nativeLabel: "English" },
    ar: { label: "Arabic", nativeLabel: "العربية" },
    // The "Beta" mark is gone from every language (owner, 2026-11-19); `beta` stays in the core for a future language.
    hi: { label: "Hindi", nativeLabel: "हिन्दी" },
    ur: { label: "Urdu", nativeLabel: "اردو" },
    bn: { label: "Bengali", nativeLabel: "বাংলা" },
    ml: { label: "Malayalam", nativeLabel: "മലയാളം" },
    fil: { label: "Filipino", nativeLabel: "Filipino" },
    fa: { label: "Persian", nativeLabel: "فارسی" },
    ru: { label: "Russian", nativeLabel: "Русский" },
    "zh-Hans": { label: "Chinese (Simplified)", nativeLabel: "简体中文" },
    fr: { label: "French", nativeLabel: "Français" },
    es: { label: "Spanish", nativeLabel: "Español" },
    "pt-BR": { label: "Portuguese (Brazil)", nativeLabel: "Português" },
    de: { label: "German", nativeLabel: "Deutsch" },
    tr: { label: "Turkish", nativeLabel: "Türkçe" },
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

/**
 * The twelve newer catalogues (LANGUAGES-15.md; moved out of `locales/beta/` by ACA-2062). A text
 * whose English says where academy data is hosted or processed (it names Doha) falls back to
 * English in each of them until a native reader has reviewed its wording (ACA-2125, CTO ruling (b)
 * of 28 Nov 2026).
 */
export const NEWER_LOCALES = [
  "bn",
  "de",
  "es",
  "fa",
  "fil",
  "fr",
  "hi",
  "ml",
  "pt-BR",
  "tr",
  "ur",
  "zh-Hans",
] as const satisfies readonly AcademorixLocale[];

/** One of the twelve newer catalogues. */
export type NewerLocale = (typeof NEWER_LOCALES)[number];

/**
 * The record that a native reader reviewed a newer language's hosting and processing wording
 * (ACA-2624). Rule: reviewed wording first, then the translation; never machine-only.
 */
export interface HostingWordingReview {
  /** Who read it: a native reader, by name. */
  readonly reader: string;
  /** The day the review finished, `YYYY-MM-DD`. */
  readonly reviewed: string;
}

/**
 * The newer languages whose hosting and processing wording a native reader has reviewed (ACA-2624).
 * Adding a language here lifts its English fallback: its catalogue must then carry the reviewed
 * translation of every hosting text (`src/check/data-hosting-claims.test.ts` holds it to that),
 * and it leaves `fallbackToEnglish.targets` in `check.config.json`. Empty until the first review
 * returns; the steps are in this package's `AGENTS.md`.
 */
export const HOSTING_WORDING_REVIEWED: Readonly<
  Partial<Record<NewerLocale, HostingWordingReview>>
> = {};

/**
 * The newer languages that still show hosting and processing texts in English: every newer
 * catalogue except those whose wording a native reader reviewed.
 *
 * @param reviewed - the review record; defaults to {@link HOSTING_WORDING_REVIEWED}.
 * @returns the language codes, in {@link NEWER_LOCALES} order.
 */
export function hostingFallbackLocales(
  reviewed: Readonly<Partial<Record<string, HostingWordingReview>>> = HOSTING_WORDING_REVIEWED,
): NewerLocale[] {
  return NEWER_LOCALES.filter((lang) => !(lang in reviewed));
}

/**
 * What is wrong with a review record ([] = nothing): a language that is not one of the newer
 * catalogues, a reader with no name, or a review day that is not `YYYY-MM-DD`.
 *
 * @param reviewed - the review record; defaults to {@link HOSTING_WORDING_REVIEWED}.
 * @returns one plain sentence per problem.
 */
export function hostingReviewProblems(
  reviewed: Readonly<Partial<Record<string, HostingWordingReview>>> = HOSTING_WORDING_REVIEWED,
): string[] {
  const newer: readonly string[] = NEWER_LOCALES;
  const out: string[] = [];
  for (const [lang, review] of Object.entries(reviewed)) {
    if (!newer.includes(lang)) out.push(`${lang} is not one of the newer catalogues`);
    if (!review || review.reader.trim() === "") out.push(`${lang} names no reader`);
    if (!review || !/^\d{4}-\d{2}-\d{2}$/.test(review.reviewed))
      out.push(`${lang} has no review day (YYYY-MM-DD)`);
  }
  return out;
}
