/*
 * The language code of a catalogue file (ACA-3044: the glob that listed them once climbed one level too few,
 * matched nothing, and no language but English ever loaded). The build lists the languages from the folder
 * (`src/build/catalogue-strings.plugin.ts` `catalogueLanguages`); a test holds that list to the real files.
 */

/**
 * The language of a catalogue path: `.../assets/lang/<code>/oversight.json` (the folder of the i18n package; the
 * older `locales/<code>/` name still reads, so a build that has not moved yet keeps working), or `null`.
 */
export function catalogueCodeOf(path: string): string | null {
  return /[\\/](?:lang|locales)[\\/]([^\\/]+)[\\/]oversight\.json$/.exec(path)?.[1] ?? null;
}
