import { readFileSync } from "node:fs";

/*
 * The Oversight catalogue, read the way the app reads it (`packages/figentra/i18n/assets/lang/<locale>/oversight.json`,
 * a flat map of key to sentence), so a journey looks for the words the screen shows and never for a copy of
 * them: a wording change in the catalogue does not break a journey, a key the screen stops showing does.
 * Arabic falls back to English per key, as the app does for a key a language does not hold yet.
 */

/** The two languages the journeys run in: English, and Arabic for the right-to-left pass. */
export type JourneyLocale = "en" | "ar";

type Catalogue = Readonly<Record<string, string>>;

function read(locale: JourneyLocale): Catalogue {
  const file = new URL(
    `../../../../packages/figentra/i18n/assets/lang/${locale}/oversight.json`,
    import.meta.url,
  );
  const catalogue: Catalogue = JSON.parse(readFileSync(file, "utf8"));
  return catalogue;
}

const CATALOGUES: Record<JourneyLocale, Catalogue> = { en: read("en"), ar: read("ar") };

/**
 * The sentence of a catalogue key, as written (its `{values}` left in place).
 *
 * @param key - an `oversight.*` key the screen shows.
 * @param locale - the language; Arabic falls back to English for a key it does not hold.
 * @returns the sentence.
 * @throws when neither catalogue holds the key: the journey names a key that does not exist.
 */
export function words(key: string, locale: JourneyLocale = "en"): string {
  const sentence = CATALOGUES[locale][key] ?? CATALOGUES.en[key];
  if (sentence === undefined) throw new Error(`no catalogue key ${key}`);
  return sentence;
}

/**
 * A pattern for a sentence with `{values}` in it (an authority's name, a product, a count): each value
 * matches any text, the rest must be as written.
 *
 * @param key - an `oversight.*` key whose sentence carries values.
 * @param locale - the language, as for {@link words}.
 * @returns a pattern that matches the sentence the screen renders.
 */
export function wordsPattern(key: string, locale: JourneyLocale = "en"): RegExp {
  const parts = words(key, locale).split(/\{[^}]+\}/);
  return new RegExp(parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".+"));
}
