// Oversight's strings, core and rest (2 Dec 2026, ACA-836; the same mechanism as the console, ACA-3042).
//
// The source catalogues stay one file per language (packages/figentra/i18n/assets/lang/<code>/oversight.json).
// The build cuts each language, as the build's mode sees it (`scripts/mode-catalogue.mjs`), into two parts and
// serves each as its own module, `virtual:oversight-ns/<namespace>-<language>`:
//
//   - `shell` (the CORE): the keys the first screen needs, those named in the files `src/main.tsx` reaches
//     by static imports (the sign-in page, the frame, the public pages, the error screens, the words the terms
//     of an authority are built from). English's chunk is preloaded by index.html (the plugin adds the
//     modulepreload), so English paints with no round trip after the entry.
//   - `rest`: every other key. A lazily imported module that reads one of them is rewritten so its `import()`
//     resolves only once the rest is in, for English (every key's fallback) and the active language, behind the
//     route's own skeleton (ui.md 5g.13: never a raw key, never a shift).
//
// The runtime (the store, the Suspense gate) and the pure build helpers (the cut, the loaders module, the
// `import()` wrap, the preload list) are shared with the console: @academorix/i18n/strings and
// @academorix/i18n/strings/split. This file is Oversight's part: what is the core, which lazy modules read the
// rest, and the Vite plugin that wires them. Which module reads which key comes from the console's static scan
// (apps/academorix/console/src/build/shell-keys.plugin.ts) pointed at this app's sources.
//
// A key the scan cannot see (one built from a variable with no literal head) is never shown raw: the app shows
// nothing for it and loads every part (src/components/i18n/i18n.tsx `missingText`).
//
// English's parts are shipped as a trie of the dotted keys, and a translation's as values in English's key order
// (the console's catalog-trie.plugin.ts and catalog-index.plugin.ts, which this imports): the keys, a third of the
// gzip size of a catalogue, are not repeated per language. Both decode to the exact object the part was cut as.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { Plugin } from "vite";

import {
  loadersModule as splitLoadersModule,
  namespaceIds,
  preloadFiles,
  rewriteImports,
  SHELL,
  splitCatalog,
  type OutputLike,
} from "../../../../../packages/figentra/i18n/src/core/strings/split.ts";
import {
  indexCatalog,
  indexedModule,
} from "../../../../academorix/console/src/build/catalog-index.plugin.ts";
import {
  trieModule,
  trieOrder,
} from "../../../../academorix/console/src/build/catalog-trie.plugin.ts";
import {
  referencedKeys,
  resolveImport,
  scanGraph,
  sourceReader,
  workspacePackages,
  type SourceReader,
} from "../../../../academorix/console/src/build/shell-keys.plugin.ts";
import { catalogueForMode } from "../../scripts/mode-catalogue.mjs";

export { SHELL, preloadFiles, rewriteImports, splitCatalog, type OutputLike };

/** The part every lazy screen waits for: the keys the first screen does not name. */
export const REST = "rest";
/** The two parts, in the order the loaders list them. */
export const NAMESPACES: readonly string[] = [SHELL, REST];
export const SOURCE_LANGUAGE = "en";

/** The i18n package's catalogues, from the repo root. */
const LANG_DIR = ["packages", "figentra", "i18n", "assets", "lang"] as const;
/** The file of a language's folder that holds Oversight's words (built so scripts/check-strings.mjs reads no key in it). */
const CATALOGUE_FILE = `${"oversight"}.json`;
/** The app's folder and the file the shell starts from, from the repo root. */
const APP_DIR = ["apps", "oversight", "oversight"] as const;
export const SHELL_ENTRIES: readonly string[] = [join(...APP_DIR, "src", "main.tsx")];

/**
 * The languages that have an Oversight catalogue: a folder of the i18n package's `assets/lang` that holds an
 * `oversight.json`, English first. Read from the disk so a language the translation run adds is served with no
 * change here (a test holds the list to the real folder: ACA-3044 once shipped English only).
 */
export function catalogueLanguages(root: string): string[] {
  const dir = join(root, ...LANG_DIR);
  if (!existsSync(dir)) return [SOURCE_LANGUAGE];
  const codes = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, CATALOGUE_FILE)))
    .map((d) => d.name)
    .filter((code) => code !== SOURCE_LANGUAGE)
    .sort();
  return [SOURCE_LANGUAGE, ...codes];
}

/** One language's catalogue as the build's mode sees it (`@production` words in, the demo's words out). */
export function readCatalogue(
  root: string,
  lang: string,
  mode: "demo" | "production",
): Record<string, string> {
  const file = join(root, ...LANG_DIR, lang, CATALOGUE_FILE);
  return catalogueForMode(JSON.parse(readFileSync(file, "utf8")) as Record<string, string>, mode);
}

export interface StringsPlan {
  /** `shell`, then `rest`. */
  namespaces: readonly string[];
  namespaceOf: (key: string) => string;
  /** Per lazily imported file: the namespaces (never the shell) its module graph reads. */
  entries: Map<string, string[]>;
  /** The files of the shell: the static import graph of `SHELL_ENTRIES`. */
  shellFiles: ReadonlySet<string>;
}

/** The resolver the scan uses: `@/` is this app's `src`, a workspace package is its source export. */
export function resolverFor(root: string): (spec: string, from: string) => string | null {
  const srcDir = join(root, ...APP_DIR, "src");
  const packages = workspacePackages(root);
  return (spec, from) => resolveImport(spec, from, srcDir, packages);
}

/**
 * Splits `keys` (English's, as the mode sees them) by who reads them. The shell is every key the files of the
 * static import graph of `main.tsx` name (a literal that is a key, or the head of a template / concatenation
 * before a variable); the rest is the others. Entries are the `import()` targets reached from the shell and, in
 * turn, from each entry, whose own static graph (the shell's files excluded) names at least one key of the rest.
 */
export function planStrings(
  root: string,
  keys: readonly string[],
  read: SourceReader = sourceReader(),
): StringsPlan {
  const resolve = resolverFor(root);
  const shell = scanGraph(
    SHELL_ENTRIES.map((e) => join(root, e)),
    resolve,
    read,
  );
  const named = referencedKeys(shell.refs, keys);
  const restKeys = keys.filter((k) => !named.has(k));
  const entries = new Map<string, string[]>();
  const seen = new Set<string>();
  const queue = [...shell.lazy];
  for (let i = 0; i < queue.length; i++) {
    const entry = queue[i]!;
    if (seen.has(entry) || shell.files.has(entry)) continue;
    seen.add(entry);
    const graph = scanGraph([entry], resolve, read, shell.files);
    if (referencedKeys(graph.refs, restKeys).size > 0) entries.set(entry, [REST]);
    for (const next of graph.lazy) if (!seen.has(next)) queue.push(next);
  }
  return {
    namespaces: NAMESPACES,
    namespaceOf: (key) => (named.has(key) ? SHELL : REST),
    entries,
    shellFiles: shell.files,
  };
}

const ids = (languages: readonly string[]) => namespaceIds("virtual:oversight-ns/", languages);

/** The id of the loaders module (`NAMESPACES`, `LOADERS`): functions/strings.function.ts imports it on demand. */
export const LOADERS_ID = "virtual:oversight-ns/loaders";

/** `virtual:oversight-ns/<namespace>-<language>`. */
export const namespaceId = (ns: string, lang: string): string =>
  `virtual:oversight-ns/${ns}-${lang}`;

/** The loaders module: both parts of every language, each its own chunk. */
export const loadersModule = (languages: readonly string[]): string =>
  splitLoadersModule(NAMESPACES, languages, { namespaceId });

/** The part of a chunk the file name is decided from (Rollup's `PreRenderedChunk`). */
export interface ChunkLike {
  facadeModuleId?: string | null;
  moduleIds?: readonly string[];
}

/**
 * The file a chunk of one language's part is written to: `assets/strings-<part>-<language>-<hash>.js`. The bundle
 * budget (packages/academorix/cli/.../oversight-bundle-budget.script.mjs) tells a language's strings from code by
 * this name, so the name is the plugin's alone: `null` for any other chunk. A chunk is a language's part when every
 * module in it is that one part (English's part is imported by the translations' modules, so it can be a shared
 * chunk with no facade) or when it is the part's own entry.
 */
export function stringsChunkName(chunk: ChunkLike, languages: readonly string[]): string | null {
  const names = ids(languages);
  const parts = (chunk.moduleIds ?? []).map((id) => names.parseNamespaceId(id));
  const first = parts[0];
  const own =
    first && parts.every((p) => p && p.ns === first.ns && p.lang === first.lang)
      ? first
      : chunk.facadeModuleId
        ? names.parseNamespaceId(chunk.facadeModuleId)
        : null;
  return own ? `assets/strings-${own.ns}-${own.lang}-[hash].js` : null;
}

export interface OversightStringsOptions {
  /** The repo root. */
  root: string;
  /** The build's mode: the catalogue each language is cut from is the mode's. */
  mode: "demo" | "production";
  /** The languages to serve (default: every folder of the i18n package with an Oversight catalogue). */
  languages?: readonly string[];
}

/**
 * The Vite side: serves the parts and the loaders module, rewrites `import()`s to wait for their strings, and
 * (build) preloads English's shell and the loaders from index.html.
 */
export function oversightStrings({
  root,
  mode,
  languages = catalogueLanguages(root),
}: OversightStringsOptions): Plugin {
  const names = ids(languages);
  const runtime = join(root, ...APP_DIR, "src", "functions", "strings.function.ts");
  const resolve = resolverFor(root);
  let plan: StringsPlan | null = null;
  const catalogs = new Map<string, Record<string, string>>();
  const catalog = (lang: string) => {
    let c = catalogs.get(lang);
    if (!c) catalogs.set(lang, (c = readCatalogue(root, lang, mode)));
    return c;
  };
  const planned = () => (plan ??= planStrings(root, Object.keys(catalog(SOURCE_LANGUAGE))));
  const parts = new Map<string, Map<string, Record<string, string>>>();
  const partsOf = (lang: string) => {
    let p = parts.get(lang);
    if (!p) parts.set(lang, (p = splitCatalog(catalog(lang), planned().namespaceOf)));
    return p;
  };
  let base = "/";
  return {
    name: "academorix:oversight-strings",
    enforce: "pre",
    configResolved(config) {
      base = config.base;
    },
    buildStart() {
      plan = null;
      catalogs.clear();
      parts.clear();
    },
    resolveId(id) {
      return id === LOADERS_ID || names.parseNamespaceId(id) ? `\0${id}` : null;
    },
    load(id) {
      if (!id.startsWith(`\0${names.prefix}`)) return null;
      if (id === `\0${LOADERS_ID}`) return loadersModule(languages);
      const m = names.parseNamespaceId(id);
      if (!m) return null;
      const strings = partsOf(m.lang).get(m.ns) ?? {};
      // English as a trie of its keys, flattened on load (the console's catalog-trie.plugin.ts): the prefixes
      // every key repeats were a third of its size.
      if (m.lang === SOURCE_LANGUAGE) return trieModule(strings);
      // A translation's values in the order English's same part yields its keys in (catalog-index.plugin.ts):
      // English is always loaded first (every key's fallback), so the keys are not shipped twice.
      const enKeys = trieOrder(partsOf(SOURCE_LANGUAGE).get(m.ns) ?? {});
      return indexedModule(namespaceId(m.ns, SOURCE_LANGUAGE), indexCatalog(strings, enKeys));
    },
    transform(code, id) {
      if (id.startsWith("\0") || id.includes("/node_modules/") || !/\.(tsx?|m?jsx?)$/.test(id))
        return null;
      if (id === runtime || !code.includes("import(")) return null;
      const out = rewriteImports(code, id, resolve, planned().entries, runtime);
      return out === null ? null : { code: out, map: null };
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        if (!ctx.bundle) return;
        const wanted = new Set([`\0${LOADERS_ID}`, `\0${namespaceId(SHELL, SOURCE_LANGUAGE)}`]);
        const files = preloadFiles(ctx.bundle as Record<string, OutputLike>, wanted);
        return files.map((file) => ({
          tag: "link",
          attrs: { rel: "modulepreload", crossorigin: true, href: `${base}${file}` },
          injectTo: "head" as const,
        }));
      },
    },
  };
}
