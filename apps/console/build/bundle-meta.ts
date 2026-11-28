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
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { Plugin } from "vite";

import { LANGUAGE_ALT } from "./aria-locales.ts";

/** One language's strings: the main catalogue, a deferred namespace, or a lazy part. */
export type CatalogModule = { lang: string; kind: string };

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
  return null;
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

/** The metadata of one build's chunks (the asset entries of the bundle are skipped). */
export function describeBundle(bundle: Record<string, { type: string }>): BundleMeta {
  const chunks: BundleMeta["chunks"] = {};
  let entry = "";
  for (const [file, out] of Object.entries(bundle)) {
    if (out.type !== "chunk") continue;
    const c = out as Chunk;
    if (c.isEntry && file.endsWith(".js")) entry ||= file;
    chunks[file] = {
      imports: [...c.imports],
      dynamicImports: [...c.dynamicImports],
      css: [...(c.viteMetadata?.importedCss ?? [])],
      catalog: catalogChunk(c.moduleIds),
    };
  }
  return { version: 1, entry, chunks };
}

/** Writes the chunk metadata to `file` after every client build. */
export function bundleMeta(file: string): Plugin {
  return {
    name: "academorix:bundle-meta",
    apply: "build",
    // After every generateBundle hook: Vite drops the empty script of a CSS-only chunk there.
    writeBundle(_options, bundle) {
      const meta = describeBundle(bundle as Record<string, { type: string }>);
      // The service worker and other secondary builds have no catalogue chunks and no index.html.
      if (!meta.entry || !Object.values(meta.chunks).some((c) => c.catalog)) return;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(meta)}\n`);
    },
  };
}
