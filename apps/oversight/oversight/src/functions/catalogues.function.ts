import coverage from "@academorix/i18n/locales/oversight-coverage.json";
import en from "@academorix/i18n/locales/en/oversight.json";

import { catalogueLoaders } from "./catalogue-loaders.function";
import { catalogueOverEnglish, type AppLocale, type CoverageManifest } from "./locales.function";

/*
 * The catalogue of each language, loaded when the language is picked (a chunk per language, and
 * only for the files that exist: the glob lists what the translation run has added, so a language
 * with no file simply has no loader and the page stays English). A file may hold any subset of
 * English's keys; it is laid over English so a missing key shows English.
 *
 * The glob climbs FIVE levels from this folder (src/functions -> src -> the app -> apps/oversight ->
 * apps -> the repo root) to the i18n package's `assets/lang/<code>/oversight.json`. It is a literal
 * because Vite reads it statically; `__tests__/catalogue-loaders.test.ts` resolves it against the real
 * folder, so a path that matches nothing fails a test instead of silently shipping English only.
 * Each match is a dynamic import: only the active language's chunk is part of the first load.
 */

const MODULES = import.meta.glob<Record<string, string>>(
  [
    "../../../../../packages/figentra/i18n/assets/lang/*/oversight.json",
    "!../../../../../packages/figentra/i18n/assets/lang/en/oversight.json",
  ],
  { import: "default" },
);

const LOADERS = catalogueLoaders(MODULES);

/** The generated coverage of each language (`locales/oversight-coverage.json`). */
export const COVERAGE: CoverageManifest = coverage;

/** English, the source catalogue, in the entry chunk. */
export const ENGLISH: Readonly<Record<string, string>> = en;

/** Whether a catalogue file exists for the language (English always does). */
export function hasCatalogue(code: AppLocale): boolean {
  return code === "en" || LOADERS.has(code);
}

/** The language's words laid over English, or `null` when it has no file or the file fails to load. */
export async function loadCatalogue(code: AppLocale): Promise<Record<string, string> | null> {
  if (code === "en") return { ...en };
  const load = LOADERS.get(code);
  if (!load) return null;
  try {
    return catalogueOverEnglish(en, await load());
  } catch {
    return null;
  }
}
