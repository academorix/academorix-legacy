// What each emitted chunk holds, for the bundle budget (ci/scripts/console-bundle-budget.mjs; 27 Nov 2026).
//
// The budget counts ONE language's download, not all fifteen (a member downloads the one language
// they read, plus English, its fallback), and checks that no catalogue, English's included, rides
// in the first load. It must know which chunks are a language's catalogue without guessing from
// file names (`ar-<hash>.js` could be anything called `ar`). The build knows: a catalogue is a
// module the catalogue plugins made
// (vite.config.ts). This writes, after each build, every chunk's static and dynamic imports and,
// when every module in it is one language's strings, that language and what kind of strings.
// The file sits outside dist/ (it is never deployed): node_modules/.cache/console-bundle/chunks.json.
//
// A language's download is not only strings: an asset only that language loads counts with it too
// (CTO ruling, 28 Nov 2026, console bundle diet). The Noto Sans SC faces (`wght.css`, 101
// unicode-range rules, ≈31 KiB gzip) load with the zh-Hans catalogue only (lib/i18n.tsx), so their
// stylesheet is zh-Hans's download, not the shared total (`LANGUAGE_ASSETS`). A dynamically imported
// stylesheet is a CSS-only chunk, whose empty script Vite drops in its own generateBundle: the plugin
// reads it before that (generateBundle, order "pre") and records the stylesheet under the language.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { Plugin } from "vite";

import { LANGUAGE_ALT } from "./aria-locales.ts";

/** One language's strings (the main catalogue, a deferred namespace, a lazy part) or an asset only it loads. */
export type CatalogModule = { lang: string; kind: string };

/**
 * Modules only one language loads, outside its catalogue: they count as that language's download.
 * `module` matches the module id; the language's loader in src/lib/i18n.tsx is the only importer.
 */
export const LANGUAGE_ASSETS: readonly { module: RegExp; lang: string; kind: string }[] = [
  // The Noto Sans SC faces: `import("@fontsource-variable/noto-sans-sc/wght.css")` with zh-Hans.
  { module: /[\\/]@fontsource-variable[\\/]noto-sans-sc[\\/]/, lang: "zh-Hans", kind: "font" },
];

const LOCALE_JSON = new RegExp(
  `[\\\\/]i18n[\\\\/]locales[\\\\/](${LANGUAGE_ALT})\\.json(?:\\?.*)?$`,
);
const INDEXED = new RegExp(`^\\0virtual:console-catalog\\/(${LANGUAGE_ALT})$`);
const DEFERRED = new RegExp(`^\\0virtual:console-i18n\\/(help|story)-(${LANGUAGE_ALT})$`);
const PART = new RegExp(`^\\0virtual:catalog-part\\/([a-z]+)\\/(${LANGUAGE_ALT})$`);

/** The language and kind of a catalogue module id, or null for any other module. */
export function catalogModule(id: string): CatalogModule | null {
  let m = LOCALE_JSON.exec(id) ?? INDEXED.exec(id);
  if (m) return { lang: m[1]!, kind: "catalog" };
  m = DEFERRED.exec(id);
  if (m) return { lang: m[2]!, kind: m[1]! };
  m = PART.exec(id);
  if (m) return { lang: m[2]!, kind: `part:${m[1]}` };
  const asset = LANGUAGE_ASSETS.find((a) => a.module.test(id));
  return asset ? { lang: asset.lang, kind: asset.kind } : null;
}

export type ChunkCatalog = { lang: string; kinds: string[] };

/**
 * The language a chunk carries when every module in it is that one language's strings; null when
 * it holds code, or two languages (the budget then counts it like any other chunk).
 */
export function catalogChunk(moduleIds: readonly string[]): ChunkCatalog | null {
  if (moduleIds.length === 0) return null;
  const found = moduleIds.map(catalogModule);
  if (found.some((c) => c === null)) return null;
  const langs = new Set(found.map((c) => c!.lang));
  if (langs.size !== 1) return null;
  return { lang: found[0]!.lang, kinds: [...new Set(found.map((c) => c!.kind))].sort() };
}

export type BundleMeta = {
  version: 1;
  /** The entry script, as dist/index.html names it (`assets/index-<hash>.js`). */
  entry: string;
  chunks: Record<
    string,
    { imports: string[]; dynamicImports: string[]; css: string[]; catalog: ChunkCatalog | null }
  >;
};

type Chunk = {
  type: "chunk";
  isEntry: boolean;
  imports: string[];
  dynamicImports: string[];
  moduleIds: readonly string[];
  viteMetadata?: { importedCss?: Set<string> };
};

/**
 * The stylesheets of chunks that are one language's download (CSS-only chunks among them, before
 * Vite drops their empty scripts): stylesheet file → that language.
 */
export function languageStylesheets(
  bundle: Record<string, { type: string }>,
): Record<string, ChunkCatalog> {
  const out: Record<string, ChunkCatalog> = {};
  for (const c of Object.values(bundle)) {
    if (!isChunk(c)) continue;
    const catalog = catalogChunk(c.moduleIds);
    if (catalog) for (const css of c.viteMetadata?.importedCss ?? []) out[css] = catalog;
  }
  return out;
}

const isChunk = (out: { type: string }): out is Chunk => out.type === "chunk";

/**
 * The metadata of one build's chunks. Asset entries are skipped, except the stylesheets
 * `languageStylesheets` found: each is listed with its language, so the budget counts it with it.
 */
export function describeBundle(
  bundle: Record<string, { type: string }>,
  stylesheets: Record<string, ChunkCatalog> = {},
): BundleMeta {
  const chunks: BundleMeta["chunks"] = {};
  let entry = "";
  for (const [file, catalog] of Object.entries(stylesheets))
    if (bundle[file]?.type === "asset")
      chunks[file] = { imports: [], dynamicImports: [], css: [], catalog };
  for (const [file, out] of Object.entries(bundle)) {
    if (!isChunk(out)) continue;
    if (out.isEntry && file.endsWith(".js")) entry ||= file;
    chunks[file] = {
      imports: [...out.imports],
      dynamicImports: [...out.dynamicImports],
      css: [...(out.viteMetadata?.importedCss ?? [])],
      catalog: catalogChunk(out.moduleIds),
    };
  }
  return { version: 1, entry, chunks };
}

/** Writes the chunk metadata to `file` after every client build. */
export function bundleMeta(file: string): Plugin {
  let stylesheets: Record<string, ChunkCatalog> = {};
  return {
    name: "academorix:bundle-meta",
    apply: "build",
    // Before Vite's own generateBundle drops the empty script of a CSS-only chunk: a language's
    // stylesheet is known only from that chunk's modules.
    generateBundle: {
      order: "pre",
      handler(_options, bundle) {
        stylesheets = languageStylesheets(bundle);
      },
    },
    // After every generateBundle hook: Vite drops the empty script of a CSS-only chunk there.
    writeBundle(_options, bundle) {
      const meta = describeBundle(bundle, stylesheets);
      // The service worker and other secondary builds have no catalogue chunks and no index.html.
      if (!meta.entry || !Object.values(meta.chunks).some((c) => c.catalog)) return;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(meta)}\n`);
    },
  };
}
