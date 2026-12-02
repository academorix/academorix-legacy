import coverage from "@academorix/i18n/locales/oversight-coverage.json";

import { strings, SOURCE_CATALOG } from "./strings.function";
import { catalogueOverEnglish, type AppLocale, type CoverageManifest } from "./locales.function";

/*
 * The catalogue of each language, in parts (ACA-836; `strings.function.ts`, src/build/catalogue-strings.plugin.ts).
 * The first screen reads the core of English and of the active language; a lazy screen waits for the rest; the
 * language overlay (`components/i18n/i18n.tsx`) loads the active language's core and then its rest. A language
 * with no file has no loader and the page stays English. A language may hold any subset of English's keys; it
 * is laid over English so a missing key shows English.
 *
 * This is the whole catalogue at once, for the places that need every word before they draw: the page of a
 * wrong configuration and the offline warm-up of the inspector's second language.
 */

/** The generated coverage of each language (`locales/oversight-coverage.json`). */
export const COVERAGE: CoverageManifest = coverage;

/**
 * The language's words laid over English (every part of both), or `null` when it has no file or the
 * files fail to load. `loadCatalogue("en")` is English as written.
 */
export async function loadCatalogue(code: AppLocale): Promise<Record<string, string> | null> {
  await strings.loadEverything(code);
  const english = strings.catalog(SOURCE_CATALOG);
  if (code === SOURCE_CATALOG) return { ...english };
  const own = strings.catalog(code);
  return Object.keys(own).length > 0 ? catalogueOverEnglish(english, own) : null;
}
