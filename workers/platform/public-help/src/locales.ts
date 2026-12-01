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
