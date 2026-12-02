// The words modules moved out of the shared catalogue into their own locale namespaces (ADR 0084 section 10, ACA-3070).
//
// A module declares a namespace (`src/modules/<m>/<id>.locale.ts`) and keeps its words in
// `<unit>/assets/lang/<locale>/<id>.json`, nested by path. `academorix gen contributions` lists every
// namespace in the catalogue index (`.generated/registries/locale-namespaces.json`): its surfaces, its
// `movedFrom` prefix and its file per language. Until the console wave rewrites the reads to typed
// `<namespace>::<path>` keys, code still names a moved word by its old dotted key, so the console's
// catalogue loader (vite.config.ts `readLocale` and the catalogue transform) adds each namespace the
// console loads back under `movedFrom`: the language's catalogue holds the same keys as before the move,
// and the per-route split (src/build/catalog-namespaces.plugin.ts), the prune and the index see no change.
// packages/figentra/i18n/scripts/catalogue-parts.mjs does the same for the i18n check and the coverage reports.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The catalogue index, repo-relative (written by `academorix gen contributions`). */
export const LOCALE_INDEX = join(".generated", "registries", "locale-namespaces.json");

/** The surface the console's bundles are (the desktop app ships the same bundles). */
export const CONSOLE_SURFACE = "console";

/** One namespace of the catalogue index, as the loader reads it. */
export interface IndexedNamespace {
  readonly id: string;
  readonly surfaces: readonly string[];
  readonly visibility: "module" | "public";
  readonly movedFrom: string | null;
  readonly locales: Readonly<Record<string, { readonly path: string }>>;
}

/** The namespaces the console loads that carry moved keys (a `movedFrom` prefix), from the index under `root`. */
export function consoleNamespaces(root: string): IndexedNamespace[] {
  const index = join(root, LOCALE_INDEX);
  if (!existsSync(index)) return [];
  const all = (JSON.parse(readFileSync(index, "utf8")).namespaces ?? []) as IndexedNamespace[];
  return all.filter(
    (n) => !!n.movedFrom && (n.visibility === "public" || n.surfaces.includes(CONSOLE_SURFACE)),
  );
}

/** The leaves of a namespace file, nested by path, each under `prefix.`: `{ "auth.account.title": "…" }`. */
export function flattenUnder(
  value: unknown,
  prefix: string,
  out: Record<string, string> = {},
): Record<string, string> {
  if (value && typeof value === "object" && !Array.isArray(value))
    for (const [k, v] of Object.entries(value)) flattenUnder(v, `${prefix}.${k}`, out);
  else if (typeof value === "string") out[prefix] = value;
  return out;
}

/** The files a language's moved words come from (absolute), for the dev server's watcher. */
export function moduleStringFiles(
  root: string,
  lang: string,
  namespaces: readonly IndexedNamespace[] = consoleNamespaces(root),
): string[] {
  return namespaces.flatMap((n) => (n.locales[lang] ? [join(root, n.locales[lang].path)] : []));
}

/** One language's moved words under their old dotted keys; a language with no file for a namespace has none. */
export function moduleStrings(
  root: string,
  lang: string,
  namespaces: readonly IndexedNamespace[] = consoleNamespaces(root),
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const n of namespaces) {
    const file = n.locales[lang]?.path;
    if (file) flattenUnder(JSON.parse(readFileSync(join(root, file), "utf8")), n.movedFrom!, out);
  }
  return out;
}

/** The shared catalogue of a language with its moved words added back (the flat file keeps none of them). */
export function withModuleStrings(
  catalog: Record<string, string>,
  root: string,
  lang: string,
): Record<string, string> {
  return { ...catalog, ...moduleStrings(root, lang) };
}
