// React Aria's built-in strings, cut to the console's languages (bundle budget, row 3.8).
//
// Every React Aria hook that says something ("Dismiss", "Select all", a date field's placeholders)
// ships its strings in 34 locales: `…/intlStrings.mjs` imports one module per locale and maps
// `"de-DE": strings`. The console speaks English, Arabic and Russian, and React Aria picks a
// table by exact locale, then by language, then falls back to en-US
// (`LocalizedStringDictionary.getStringsForLocale`), so for every locale the console can be in it
// reads the same table with or without the other 31. The build drops their imports and map entries.
// This is what Adobe's `@react-aria/optimize-locales-plugin` does, without adding a dependency.

/** The languages the console's catalogues and React Aria provider can be in. */
export const CONSOLE_LANGUAGES = ["en", "ar", "ru"] as const;

const IMPORT_LINE =
  /^import (\$[\w$]+) from "(?:\.{1,2}\/[^"]*\/)?([a-z]{2}-[A-Z]{2})\.mjs";\r?\n/gm;
const MAP_ENTRY = /^[ \t]*"([a-z]{2}-[A-Z]{2})": (\$[\w$]+),?[ \t]*\r?\n/gm;

/** React Aria's (and React Stately's) modules: the only ones this ever touches. */
export const isAriaModule = (id: string): boolean =>
  /[\\/]node_modules[\\/](?:react-aria|react-aria-components|react-stately|@react-aria[\\/][^\\/]+|@react-stately[\\/][^\\/]+)[\\/]dist[\\/].*\.mjs(\?.*)?$/.test(
    id,
  );

/**
 * A locale string map without the locales outside `languages`, or null when `code` is not such a
 * map (a module importing `xx-YY.mjs` files AND mapping `"xx-YY": …` to them).
 */
export function keepLocales(
  code: string,
  languages: readonly string[] = CONSOLE_LANGUAGES,
): string | null {
  const imported = new Map<string, string>(); // identifier -> locale
  for (const m of code.matchAll(IMPORT_LINE)) imported.set(m[1]!, m[2]!);
  if (imported.size === 0) return null;
  const mapped = [...code.matchAll(MAP_ENTRY)].filter((m) => imported.get(m[2]!) === m[1]);
  if (mapped.length === 0) return null;
  const keep = (locale: string) => languages.includes(locale.slice(0, 2));
  // Never leave a map without its en-US fallback.
  if (!mapped.some((m) => m[1] === "en-US")) return null;
  const drop = new Set([...imported].filter(([, l]) => !keep(l)).map(([id]) => id));
  const out = code
    .replace(IMPORT_LINE, (line, id: string) => (drop.has(id) ? "" : line))
    .replace(MAP_ENTRY, (line, _l: string, id: string) => (drop.has(id) ? "" : line));
  // A dropped table still read anywhere else: leave the module as it was.
  const word = (id: string) => new RegExp(`(?<![\\w$])${id.replace(/\$/g, "\\$")}(?![\\w$])`);
  return [...drop].some((id) => word(id).test(out)) ? null : out;
}
