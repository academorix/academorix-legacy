/*
 * The language code of a catalogue file and the loader table built from the glob in
 * `catalogues.function.ts`. A pure module with no `import.meta.glob`, so a unit test can run it on the
 * real file list (ACA-3044: the glob once climbed one level too few, matched nothing, and no language
 * but English ever loaded).
 */

/** A lazy loader of one language's words (a dynamic import, so a chunk of its own). */
export type CatalogueLoader = () => Promise<Record<string, string>>;

/**
 * The language of a catalogue path: `.../assets/lang/<code>/oversight.json` (the folder of the i18n package; the
 * older `locales/<code>/` name still reads, so a build that has not moved yet keeps working), or `null`.
 */
export function catalogueCodeOf(path: string): string | null {
  return /[\\/](?:lang|locales)[\\/]([^\\/]+)[\\/]oversight\.json$/.exec(path)?.[1] ?? null;
}

/** One loader per language the glob found (English is never in the table: it is in the entry chunk). */
export function catalogueLoaders(
  modules: Readonly<Record<string, CatalogueLoader>>,
): Map<string, CatalogueLoader> {
  return new Map(
    Object.entries(modules).flatMap(([path, load]) => {
      const code = catalogueCodeOf(path);
      return code && code !== "en" ? [[code, load] as const] : [];
    }),
  );
}
