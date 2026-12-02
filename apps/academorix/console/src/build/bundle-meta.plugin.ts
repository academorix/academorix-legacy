// What each emitted chunk holds, for the bundle budget (packages/academorix/cli/src/core/scripts/check/console-bundle-budget.script.mjs; 27 Nov 2026).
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
//
// It also records which modules a product app owns that any chunk holds (`productModules`, product-guards.ts; ADR 0079
// decision 6): by module path, never by chunk name. The budget fails when the list is missing or not empty, so the
// console bundle holds no Venue code (nor three.js) even when a shared package pulls it in.
//
// The file also records whether the build was deploy-like (console bundle diet, gate fix): for every
// variable packages/academorix/cli/src/config/ci/console-deploy-env.json lists, whether the build had it set, as a boolean, never
// the value, plus the app env. The budget fails a CI measurement without the deploy's public keys
// (posthog-js alone is ≈115 KiB gzip that a keyless build drops).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { Plugin } from "vite";

import { LANGUAGE_ALT } from "./aria-locales.plugin.ts";
import { productModules } from "./product-guards.ts";

/** One language's strings (the main catalogue, a deferred namespace, a lazy part) or an asset only it loads. */
export type CatalogModule = { lang: string; kind: string };

/**
 * Modules only one language loads, outside its catalogue: they count as that language's download.
 * `module` matches the module id; the language's loader in src/components/i18n/i18n.tsx is the only importer.
 */
export const LANGUAGE_ASSETS: readonly { module: RegExp; lang: string; kind: string }[] = [
  // The Noto Sans SC faces: `import("@fontsource-variable/noto-sans-sc/wght.css")` with zh-Hans.
  { module: /[\\/]@fontsource-variable[\\/]noto-sans-sc[\\/]/, lang: "zh-Hans", kind: "font" },
];

const LOCALE_JSON = new RegExp(
  `[\\\\/]i18n[\\\\/]assets[\\\\/]lang[\\\\/](${LANGUAGE_ALT})\\.json(?:\\?.*)?$`,
);
const INDEXED = new RegExp(`^\\0virtual:console-catalog\\/(${LANGUAGE_ALT})$`);
const DEFERRED = new RegExp(`^\\0virtual:console-i18n\\/(help|story)-(${LANGUAGE_ALT})$`);
const PART = new RegExp(`^\\0virtual:catalog-part\\/([a-z]+)\\/(${LANGUAGE_ALT})$`);
const NAMESPACE = new RegExp(`^\\0virtual:console-ns\\/([a-z0-9-]+?)-(${LANGUAGE_ALT})$`);

/** The language and kind of a catalogue module id, or null for any other module. */
export function catalogModule(id: string): CatalogModule | null {
  let m = LOCALE_JSON.exec(id) ?? INDEXED.exec(id);
  if (m) return { lang: m[1]!, kind: "catalog" };
  m = DEFERRED.exec(id);
  if (m) return { lang: m[2]!, kind: m[1]! };
  m = PART.exec(id);
  if (m) return { lang: m[2]!, kind: `part:${m[1]}` };
  m = NAMESPACE.exec(id);
  if (m) return { lang: m[2]!, kind: `ns:${m[1]}` };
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

/** Which listed public build variables the build had (booleans only, never a value) and its app env. */
export type BuildRecord = { appEnv: string; set: Record<string, boolean> };

export type BundleMeta = {
  version: 1;
  /** The entry script, as dist/index.html names it (`assets/index-<hash>.js`). */
  entry: string;
  chunks: Record<
    string,
    { imports: string[]; dynamicImports: string[]; css: string[]; catalog: ChunkCatalog | null }
  >;
  /** Every module id under a product app's paths that any chunk holds (product-guards.ts). Empty when the build is clean. */
  productModules: string[];
  build?: BuildRecord;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The variable names packages/academorix/cli/src/config/ci/console-deploy-env.json lists (its `build` and `notSet`): names only. */
export function deployEnvNames(file: string): string[] {
  const list: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!isRecord(list) || !isRecord(list.build) || !Array.isArray(list.notSet))
    throw new Error(`${file} is not the console deploy env list ({ build, notSet, … })`);
  const notSet = list.notSet.filter((n): n is string => typeof n === "string");
  return [...new Set([...Object.keys(list.build), ...notSet])].sort();
}

/** Whether each name was set (non-empty) in the build's env, and the app env. Values are never recorded. */
export function buildRecord(
  env: Readonly<Record<string, string | undefined>>,
  names: readonly string[],
): BuildRecord {
  return {
    appEnv: (env.VITE_APP_ENV ?? "").trim(),
    set: Object.fromEntries(names.map((n) => [n, (env[n] ?? "").trim() !== ""])),
  };
}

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
  const moduleIds: string[] = [];
  let entry = "";
  for (const [file, catalog] of Object.entries(stylesheets))
    if (bundle[file]?.type === "asset")
      chunks[file] = { imports: [], dynamicImports: [], css: [], catalog };
  for (const [file, out] of Object.entries(bundle)) {
    if (!isChunk(out)) continue;
    moduleIds.push(...out.moduleIds);
    if (out.isEntry && file.endsWith(".js")) entry ||= file;
    chunks[file] = {
      imports: [...out.imports],
      dynamicImports: [...out.dynamicImports],
      css: [...(out.viteMetadata?.importedCss ?? [])],
      catalog: catalogChunk(out.moduleIds),
    };
  }
  return { version: 1, entry, chunks, productModules: productModules(moduleIds) };
}

/** Writes the chunk metadata to `file` after every client build, with `build` (deploy-like or not) when given. */
export function bundleMeta(file: string, build?: BuildRecord): Plugin {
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
      writeFileSync(file, `${JSON.stringify(build ? { ...meta, build } : meta)}\n`);
    },
  };
}
