// The console's strings by namespace (27 Nov 2026 CTO ruling; rebuilt 2 Dec 2026, ACA-3042).
//
// The source catalogues stay one file per language (packages/figentra/i18n/assets/lang). The build cuts
// each language, as the console reads it (vite.config.ts `finalCatalog`), into namespaces and serves
// each as its own module, `virtual:console-ns/<namespace>-<language>`:
//
//   - `shell`: the keys the shell's files name (src/build/shell-strings.plugin.ts: derived from a scan
//     of their static import graph), what the first screen paints with. English's chunk is preloaded by
//     index.html (the plugin adds the modulepreload), so English paints with no round trip after the
//     entry. src/functions/strings.function.ts loads the shell for the active language too.
//   - one namespace per route section (src/build/route-sections.plugin.ts `sectionOf`, or the folder of
//     a lazy feature): the keys only that section's lazily imported modules read.
//   - `common`: keys two or more sections read, keys no source names literally, and the sections too
//     small to be worth a chunk per language.
//
// Every `import()` of a console module whose files read route strings is rewritten to wait for them:
// `import("@/x")` becomes `__withStrings(import("@/x"), ["money", "common"])`, so the router's lazy
// routes, and any other lazy module, resolve only once their namespaces are in (English, every key's
// fallback, and the active language), behind their Suspense skeleton. The chunk and its strings
// download side by side: no extra round trip.
//
// The runtime (the store, the Suspense gate) and the pure build helpers (the cut, the loaders module,
// the `import()` wrap, the preload list) are shared with Oversight: @academorix/i18n/strings and
// @academorix/i18n/strings/split. This file is the console's part: what is the shell, what each route
// reads, and the Vite plugin that wires them.
//
// Which module reads which key comes from a static scan of the sources (packages/figentra/i18n/src/core/strings/scan.ts, the console's part in src/build/shell-keys.plugin.ts).
// A key the scan cannot see is never shown raw: the console shows nothing for it and loads every
// namespace (functions/strings.function.ts). A translation's namespace carries values only, laid out
// in the order English's same namespace module yields its keys (packages/figentra/i18n/src/core/strings/indexed.ts).
import { join, relative, sep } from "node:path";

// The package's own source, by path: vite.config.ts loads this file before any workspace package has
// a dist/ (the config already reaches the i18n package's files by path), so the export would not resolve.
import {
  COMMON,
  SHELL,
  loadersModule as splitLoadersModule,
  namespaceIds,
  preloadFiles,
  rewriteImports,
  splitCatalog,
  type OutputLike,
} from "../../../../../packages/figentra/i18n/src/core/strings/split.ts";
import type { Plugin } from "vite";

import { CONSOLE_LANGUAGES } from "./aria-locales.plugin.ts";
import { indexCatalog, indexedModule } from "@academorix/i18n/strings/indexed";
import {
  referencedKeys,
  scanGraph,
  sourceReader,
  type SourceReader,
} from "@academorix/i18n/strings/scan";
import { trieModule, trieOrder } from "@academorix/i18n/strings/trie";
import { sectionOf } from "./route-sections.plugin.ts";
import { resolverFor, shellReach } from "./shell-keys.plugin.ts";
import { inShellFamilies } from "./shell-strings.plugin.ts";

export { COMMON, SHELL, preloadFiles, rewriteImports, splitCatalog, type OutputLike };
export const SOURCE_LANGUAGE = "en";

/** A section with fewer keys of its own rides in `common`: not worth fifteen more chunks. */
export const MIN_NAMESPACE_KEYS = 150;

const ids = namespaceIds("virtual:console-ns/", CONSOLE_LANGUAGES);
const PREFIX = ids.prefix;
/** The module of the loaders (`NAMESPACES`, `LOADERS`): functions/strings.function.ts imports it on demand. */
export const LOADERS_ID = ids.loadersId;

/** `virtual:console-ns/<namespace>-<language>`. */
export const namespaceId = ids.namespaceId;

/** The namespace and language of a `virtual:console-ns/…` id (with or without the `\0`), or null. */
export const parseNamespaceId = ids.parseNamespaceId;

/** The loaders module: every namespace of every language, each its own chunk. */
export const loadersModule = (namespaces: readonly string[], languages: readonly string[]) =>
  splitLoadersModule(namespaces, languages, ids);

/** The namespace a lazily imported file's strings belong to: its route section or its feature folder. */
export function entrySection(file: string, root: string): string {
  const section = sectionOf(file);
  const parts = relative(join(root, "apps", "academorix", "console", "src"), file).split(sep);
  const name =
    section ??
    (parts[0] === ".."
      ? "packages"
      : parts[0] === "components" && parts.length > 2
        ? parts[1] === "dashboard"
          ? `dashboard-${parts[2]!.replace(/\.[a-z]+$/, "")}`
          : parts[1]!
        : parts[0]!.replace(/\.[a-z]+$/, ""));
  const clean =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "lazy";
  return clean === SHELL || clean === COMMON ? `${clean}-lazy` : clean;
}

export interface StringsPlan {
  /** `shell`, `common`, then the route namespaces, by name. */
  namespaces: string[];
  namespaceOf: (key: string) => string;
  /** Per lazily imported file: the namespaces (never the shell) its module graph reads. */
  entries: Map<string, string[]>;
}

/**
 * Splits `keys` (English's, as the console reads them) by who reads them. Entries are the `import()`
 * targets reached from the shell and, in turn, from each entry; an entry's files are its static
 * import graph, the shell's files excluded (their keys are the shell's).
 */
export function planStrings(
  root: string,
  keys: readonly string[],
  read: SourceReader = sourceReader(),
): StringsPlan {
  const resolve = resolverFor(root);
  const shell = shellReach(root, read);
  // The shell: the keys its files name (the scan) and the families it builds from a variable.
  const named = referencedKeys(shell.refs, keys);
  const inShell = (k: string) => named.has(k) || inShellFamilies(k);
  const routeKeys = keys.filter((k) => !inShell(k));
  const reads = new Map<string, string[]>();
  const queue = [...shell.lazy];
  for (let i = 0; i < queue.length; i++) {
    const entry = queue[i]!;
    if (reads.has(entry) || shell.files.has(entry)) continue;
    const graph = scanGraph([entry], resolve, read, shell.files);
    reads.set(entry, [...referencedKeys(graph.refs, routeKeys)]);
    for (const next of graph.lazy) if (!reads.has(next)) queue.push(next);
  }
  // A key one section reads is that section's; any other key is common.
  const readers = new Map<string, Set<string>>();
  for (const [entry, keysRead] of reads) {
    const section = entrySection(entry, root);
    for (const k of keysRead) {
      let set = readers.get(k);
      if (!set) readers.set(k, (set = new Set()));
      set.add(section);
    }
  }
  const owner = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const k of routeKeys) {
    const set = readers.get(k);
    const ns = set?.size === 1 ? [...set][0]! : COMMON;
    owner.set(k, ns);
    counts.set(ns, (counts.get(ns) ?? 0) + 1);
  }
  for (const [k, ns] of owner)
    if (ns !== COMMON && counts.get(ns)! < MIN_NAMESPACE_KEYS) owner.set(k, COMMON);
  const namespaceOf = (key: string) => (inShell(key) ? SHELL : (owner.get(key) ?? COMMON));
  const entries = new Map<string, string[]>();
  for (const [entry, keysRead] of reads) {
    const list = [...new Set(keysRead.map(namespaceOf))].sort();
    if (list.length) entries.set(entry, list);
  }
  const routes = [...new Set(owner.values())].filter((n) => n !== COMMON).sort();
  return { namespaces: [SHELL, COMMON, ...routes], namespaceOf, entries };
}

export interface StringsOptions {
  /** The repo root. */
  root: string;
  /** A language's catalogue as the console reads it (pruned, without deferred namespaces …). */
  catalog: (lang: string) => Record<string, string>;
  /** The languages to serve (default: the console's fifteen). */
  languages?: readonly string[];
}

/**
 * The Vite side: serves the namespaces and the loaders module, rewrites `import()`s to wait for
 * their strings, and (build) preloads English's shell and the loaders from index.html.
 */
export function consoleStrings({
  root,
  catalog,
  languages = CONSOLE_LANGUAGES,
}: StringsOptions): Plugin {
  const runtime = join(
    root,
    "apps",
    "academorix",
    "console",
    "src",
    "functions",
    "strings.function.ts",
  );
  const resolve = resolverFor(root);
  let plan: StringsPlan | null = null;
  const parts = new Map<string, Map<string, Record<string, string>>>();
  const planned = () => {
    plan ??= planStrings(root, Object.keys(catalog(SOURCE_LANGUAGE)));
    return plan;
  };
  const partsOf = (lang: string) => {
    let p = parts.get(lang);
    if (!p) parts.set(lang, (p = splitCatalog(catalog(lang), planned().namespaceOf)));
    return p;
  };
  let base = "/";
  return {
    name: "academorix:console-strings",
    enforce: "pre",
    configResolved(config) {
      base = config.base;
    },
    buildStart() {
      plan = null;
      parts.clear();
    },
    resolveId(id) {
      return id === LOADERS_ID || parseNamespaceId(id) ? `\0${id}` : null;
    },
    load(id) {
      if (!id.startsWith(`\0${PREFIX}`)) return null;
      if (id === `\0${LOADERS_ID}`) return loadersModule(planned().namespaces, languages);
      const m = parseNamespaceId(id);
      if (!m) return null;
      const strings = partsOf(m.lang).get(m.ns) ?? {};
      // English as a trie of its keys, flattened on load (packages/figentra/i18n/src/core/strings/trie.ts).
      if (m.lang === SOURCE_LANGUAGE) return trieModule(strings);
      // A translation's values in the order English's namespace module yields its keys in.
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
