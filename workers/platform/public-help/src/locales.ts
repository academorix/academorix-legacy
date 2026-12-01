/**
 * The fifteen interface languages the public help Worker accepts (ADR 0083, S4 addendum A2), and
 * the words the model is told to answer in. A locale outside the list reads as English.
 *
 * Written out as a union (not computed from the array) so the type stays readable wherever it
 * travels; `satisfies` keeps the array and the union in step.
 */

/** One of the fifteen interface languages. */
export type PublicLocale =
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

/** Every public locale, in the order of the ADR's eval list. */
export const PUBLIC_LOCALES = [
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
] as const satisfies readonly PublicLocale[];

const KNOWN: ReadonlySet<string> = new Set(PUBLIC_LOCALES);

/** Whether a value is one of the fifteen locales. */
export function isPublicLocale(v: unknown): v is PublicLocale {
  return typeof v === "string" && KNOWN.has(v);
}

/** The locale, or English for anything else. */
export function asPublicLocale(v: unknown): PublicLocale {
  return isPublicLocale(v) ? v : "en";
}

/** The language the answer is written in, as the model reads it. */
export const LANGUAGE_NAME: Readonly<Record<PublicLocale, string>> = {
  en: "English",
  ar: "Modern Standard Arabic",
  hi: "Hindi",
  ur: "Urdu",
  bn: "Bengali",
  ml: "Malayalam",
  fil: "Filipino",
  fa: "Persian",
  ru: "Russian",
  "zh-Hans": "Simplified Chinese",
  fr: "French",
  es: "Spanish",
  "pt-BR": "Brazilian Portuguese",
  de: "German",
  tr: "Turkish",
};

/** A locale the public corpus holds: English and Arabic only. */
export type CorpusLocale = "en" | "ar";

/**
 * The locales the corpus indexes (ADR 0083 A2, the corpus rule of 1 Dec 2026): only the
 * source-of-truth pages, English (the source) and Arabic (the second launch language, with a
 * native reviewer). The other thirteen landing locales are machine translations awaiting native
 * reads, so they never enter the corpus and are never quoted as fact; the A2 eval measured them
 * retrieving the en and ar pages across languages, and every bar passed with bge-m3. Claude still
 * answers in the visitor's language. A locale joins only once it has a named native reader in the
 * readiness config, with an eval re-run (ACA-2994): changing this list is a reviewed change, and
 * `__tests__/corpus.test.ts` pins it.
 */
export const CORPUS_LOCALES = ["en", "ar"] as const satisfies readonly CorpusLocale[];

const IN_CORPUS: ReadonlySet<string> = new Set(CORPUS_LOCALES);

/** Whether a value is a corpus locale (en or ar). */
export function isCorpusLocale(v: unknown): v is CorpusLocale {
  return typeof v === "string" && IN_CORPUS.has(v);
}
