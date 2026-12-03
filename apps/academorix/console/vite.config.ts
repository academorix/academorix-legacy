import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import {
  defaultClientConditions,
  defineConfig,
  loadEnv,
  transformWithOxc,
  type Plugin,
} from "vite";
import { VitePWA } from "vite-plugin-pwa";

import {
  isAriaModule,
  keepLocales,
  LANGUAGE_ALT,
  TRANSLATED_ALT,
  type CONSOLE_LANGUAGES,
} from "./src/build/aria-locales.plugin.ts";
import { indexCatalog, indexedModule } from "@academorix/i18n/strings/indexed";
import { moduleStringFiles, withModuleStrings } from "./src/build/catalog-modules.plugin.ts";
import { consoleStrings } from "./src/build/catalog-namespaces.plugin.ts";
import { catalogParts, withoutParts } from "./src/build/catalog-parts.plugin.ts";
import { trieModule, trieOrder } from "@academorix/i18n/strings/trie";
import {
  dropSameAsSource,
  onlyDeferred,
  pruneCatalog,
  reachableForeign,
  readSources,
  withoutDeferred,
  type DeferredNamespace,
} from "./src/build/catalog-prune.plugin.ts";
import { buildRecord, bundleMeta, deployEnvNames } from "./src/build/bundle-meta.plugin.ts";
import { buildId, versionFile } from "./src/build/build-id.plugin.ts";
import { desktopBuild } from "./src/build/desktop.plugin.ts";
import { devToolsBuild, withoutDevTools } from "./src/build/dev-tools.plugin.ts";
import { isEncoreClient, stripServiceBinds } from "./src/build/encore-binds.plugin.ts";
import { heroUiProCss } from "./src/build/heroui-pro-css.plugin.ts";
import {
  isMaplibreSource,
  isMltImport,
  MAPLIBRE_WORKER_CHUNK,
  maplibreBundleProblems,
  mltProblems,
  NO_MLT_ID,
  NO_MLT_MODULE,
} from "./src/build/maplibre-core.plugin.ts";
import { routeSectionChunks, type ModuleGraph } from "./src/build/route-sections.plugin.ts";
import { sideEffectFree } from "./src/build/side-effect-free.plugin.ts";

/*
 * The academy console: a static SPA. Deployed later as Cloudflare Workers static assets
 * (wrangler.jsonc, SPA fallback) and wrapped by Tauri v2 for desktop; installable PWA.
 */
/**
 * The shared catalogues (en and the fourteen translations) without the mobile and operator strings console code can't
 * reach (`build/catalog-prune.mjs`): ~20% of every catalogue, and every member loads en.
 */
const CATALOG_FILE = new RegExp(
  `[\\\\/]i18n[\\\\/]assets[\\\\/]lang[\\\\/](${LANGUAGE_ALT})\\.json$`,
);
const TRANSLATION_FILE = new RegExp(
  `[\\\\/]i18n[\\\\/]assets[\\\\/]lang[\\\\/](${TRANSLATED_ALT})\\.json$`,
);
const TRANSLATION_BASENAME = new RegExp(`(?:^|[\\\\/])(?:${TRANSLATED_ALT})\\.json$`);
const TRANSLATION_SUFFIX = new RegExp(`(${TRANSLATED_ALT})\\.json$`);
const DEFERRED_ID = new RegExp(`^\\0virtual:console-i18n\\/(help|story)-(${LANGUAGE_ALT})$`);
const localeFile = (lang: string) =>
  fileURLToPath(
    new URL(`../../../packages/figentra/i18n/assets/lang/${lang}.json`, import.meta.url),
  );
/** The repo root: the catalogue index and the module namespaces' files are repo-relative. */
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
/**
 * A language's shared catalogue with the words modules moved into their own namespaces added back under their
 * old keys (src/build/catalog-modules.plugin.ts, ACA-3070): the console reads the same keys as before a move.
 */
const readLocale = (lang: string) =>
  withModuleStrings(
    JSON.parse(readFileSync(localeFile(lang), "utf8")) as Record<string, string>,
    REPO_ROOT,
    lang,
  );

let consoleReach: ReturnType<typeof reachableForeign> | null = null;
/** The mobile / operator keys console code can reach (computed once per process). */
function reachable() {
  consoleReach ??= reachableForeign(
    readSources(
      [
        fileURLToPath(new URL("./src", import.meta.url)),
        fileURLToPath(new URL("../../../packages", import.meta.url)),
      ],
      // The build plugins name keys in their comments: they are not console code (readSources).
      [fileURLToPath(new URL("./src/build", import.meta.url))],
    ),
  );
  return consoleReach;
}

function consoleCatalogs(devTools: boolean): Plugin {
  let en: Record<string, string> | null = null;
  return {
    name: "academorix:console-catalogs",
    enforce: "pre",
    // `virtual:console-i18n/<ns>-<locale>`: one deferred namespace of one language, its own chunk.
    resolveId(id) {
      return id.startsWith("virtual:console-i18n/") ? `\0${id}` : null;
    },
    load(id) {
      const m = DEFERRED_ID.exec(id);
      if (!m) return null;
      const ns = m[1] as DeferredNamespace;
      this.addWatchFile(localeFile(m[2]!));
      const strings = onlyDeferred(readLocale(m[2]!), ns);
      // English as a trie of its keys, flattened on load (packages/figentra/i18n/src/core/strings/trie.ts).
      if (m[2] === "en") return trieModule(strings);
      // A translation's values in the order of the English chunk it is always loaded with
      // (`useDeferredCatalog` fetches English too; packages/figentra/i18n/src/core/strings/indexed.ts): the order the English
      // trie module yields its keys in.
      this.addWatchFile(localeFile("en"));
      const enKeys = trieOrder(onlyDeferred(readLocale("en"), ns));
      return indexedModule(`virtual:console-i18n/${ns}-en`, indexCatalog(strings, enKeys));
    },
    transform(code, id) {
      const lang = CATALOG_FILE.exec(id)?.[1];
      if (!lang) return null;
      const reach = reachable();
      // The words modules moved into their own namespaces come back under their old keys
      // (src/build/catalog-modules.plugin.ts).
      for (const file of moduleStringFiles(REPO_ROOT, lang)) this.addWatchFile(file);
      // The help and story strings ride in their own chunks (`virtual:console-i18n/*`); a
      // production build carries no Dev tools strings (src/build/dev-tools.plugin.ts).
      const catalog = withoutDevTools(
        withoutDeferred(pruneCatalog(withModuleStrings(JSON.parse(code), REPO_ROOT, lang), reach)),
        devTools,
      );
      if (lang === "en") return { code: JSON.stringify(catalog), map: null };
      // A translation drops what is word for word the English text: English is every key's fallback.
      en ??= withModuleStrings(
        JSON.parse(readFileSync(id.replace(TRANSLATION_SUFFIX, "en.json"), "utf8")),
        REPO_ROOT,
        "en",
      );
      return { code: JSON.stringify(dropSameAsSource(catalog, en!)), map: null };
    },
  };
}

/**
 * A language's catalogue as the console reads it: the same steps as consoleCatalogs then
 * catalogParts (no unreachable mobile / operator keys, no help / story / Website-editor strings, no
 * Dev tools strings in production, a translation without what is word for word English).
 */
function finalCatalog(lang: string, devTools: boolean): Record<string, string> {
  const catalog = withoutDevTools(
    withoutDeferred(pruneCatalog(readLocale(lang), reachable())),
    devTools,
  );
  return withoutParts(lang === "en" ? catalog : dropSameAsSource(catalog, readLocale("en")));
}

/**
 * The translated catalogues as values in the English key order (build only; `packages/figentra/i18n/src/core/strings/indexed.ts`):
 * the keys were over a third of each file (~110 KiB gzip apiece). An import of `ar.json` /
 * `ru.json` resolves to a module that imports the English catalogue (loaded with every language) and
 * rebuilds the same object the plugins above would have produced. The English module itself ships as
 * a trie of its keys, flattened on load (packages/figentra/i18n/src/core/strings/trie.ts; ≈46 KiB gzip of its 342), so the
 * values are laid out in the order that flattening yields (`trieOrder`). buildEnd checks that the
 * English module really yields the keys, in the order, the values were laid out against.
 */
function indexedCatalogs(devTools: boolean): Plugin {
  // The chunk is named after the last segment: `ar-<hash>.js`, as before.
  const PREFIX = "\0virtual:console-catalog/";
  const final = (lang: (typeof CONSOLE_LANGUAGES)[number]) => finalCatalog(lang, devTools);
  let laidOut: string[] | null = null;
  let built: string[] | null = null;
  let enId: string | null = null;
  return {
    name: "academorix:indexed-catalogs",
    enforce: "pre",
    apply: "build",
    buildStart() {
      laidOut = built = enId = null;
    },
    async resolveId(source, importer, options) {
      if (source.startsWith("\0") || !TRANSLATION_BASENAME.test(source)) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      const lang = resolved && TRANSLATION_FILE.exec(resolved.id)?.[1];
      // Side-effect free: an import nothing reads (ACADEMORIX_CATALOGS) is still dropped.
      return lang ? { id: `${PREFIX}${lang}`, moduleSideEffects: false } : null;
    },
    async load(id) {
      if (!id.startsWith(PREFIX)) return null;
      const lang = id.slice(PREFIX.length) as Exclude<(typeof CONSOLE_LANGUAGES)[number], "en">;
      if (!enId) {
        const en = await this.resolve(
          "@academorix/i18n/locales/en.json",
          fileURLToPath(new URL("./src/components/i18n/i18n.tsx", import.meta.url)),
        );
        if (!en) throw new Error("@academorix/i18n/locales/en.json did not resolve");
        enId = en.id;
      }
      laidOut ??= trieOrder(final("en"));
      return indexedModule(enId, indexCatalog(final(lang), laidOut));
    },
    // After catalogParts: what the English module finally holds, shipped as a trie module (a JS
    // module from here on: the JSON plugin leaves it alone) and the key order it yields.
    transform(code, id) {
      if (!/[\\/]i18n[\\/]assets[\\/]lang[\\/]en\.json$/.test(id)) return null;
      const catalog: Record<string, string> = JSON.parse(code);
      built = trieOrder(catalog);
      return { code: trieModule(catalog), map: null, moduleType: "js" };
    },
    buildEnd(error) {
      if (error || !laidOut) return;
      if (!built || built.length !== laidOut.length || built.some((k, i) => k !== laidOut![i]))
        this.error(
          "the translations were laid out against other English keys than the en module holds",
        );
    },
  };
}

/**
 * The generated Encore client without its per-method `.bind(this)` lines (~8 KiB gzip of the first
 * load; `src/build/encore-binds.plugin.ts`). The console only ever calls the methods on their service client.
 */
function encoreClientBinds(): Plugin {
  return {
    name: "academorix:encore-client-binds",
    enforce: "pre",
    transform(code, id) {
      return isEncoreClient(id) ? { code: stripServiceBinds(code), map: null } : null;
    },
  };
}

/**
 * React Aria's built-in strings in the console's languages only (the fifteen languages;
 * `src/build/aria-locales.plugin.ts`): the other 31 locales were never read.
 */
function ariaLocales(): Plugin {
  return {
    name: "academorix:aria-locales",
    enforce: "pre",
    transform(code, id) {
      if (!isAriaModule(id)) return null;
      const out = keepLocales(code);
      return out === null ? null : { code: out, map: null };
    },
  };
}

/**
 * MapLibre's worker as a chunk of the main build (row 57 / bundle total). MapLibre 6 ships ESM
 * only, and since 6.13 its dist/ map and worker bundles each carry the whole core (~140 KiB gzip
 * twice; `maplibre-gl-shared.mjs` is an empty placeholder). The build therefore bundles MapLibre's
 * sources (the package ships src/ with its codegen committed): `maplibre-gl` resolves to
 * src/index.ts and the worker chunk is emitted from src/source/worker.ts, so the modules both use
 * land in shared chunks once, and MapLibre starts the worker as a module worker. The sources are
 * compiled with MapLibre's own TypeScript settings (`MAPLIBRE_TSCONFIG`), as its dist/ is.
 * `maplibreBundleProblems` (src/build/maplibre-core.plugin.ts) fails the build if the core is ever emitted
 * twice again or the worker would load app code. Dev keeps dist/ and Vite's `?worker&url`.
 * MapLibre's MLT tile decoder (`@maplibre/mlt`) resolves to a stub: the console's tiles are MVT
 * (`mltProblems`, src/build/maplibre-core.plugin.ts, fails the build if the decoder ships or MVT can't decode).
 */
function maplibreWorker(): Plugin {
  const ID = "virtual:maplibre-worker-url";
  let build = false;
  let root: string | null = null;
  return {
    name: "academorix:maplibre-worker",
    // Before Vite's resolver: the bare `maplibre-gl` import must reach the sources, not dist/.
    enforce: "pre",
    configResolved(c) {
      build = c.command === "build";
    },
    async resolveId(id, importer) {
      if (id === ID) return `\0${ID}`;
      if (build && isMltImport(id, importer)) return NO_MLT_ID;
      if (!build || id !== "maplibre-gl") return null;
      root ??= await maplibreRoot(this, importer);
      return join(root, "src", "index.ts");
    },
    // MapLibre's classes declare fields their base constructors set (StructArray's views): under
    // the console's class-field semantics those declarations would reset them to undefined.
    async transform(code, id) {
      if (!build || !isMaplibreSource(id)) return null;
      const out = await transformWithOxc(code, id, {
        lang: "ts",
        sourcemap: true,
        tsconfig: MAPLIBRE_TSCONFIG,
      });
      return { code: out.code, map: out.map, moduleType: "js" };
    },
    async load(id) {
      if (id === NO_MLT_ID) return NO_MLT_MODULE;
      if (id !== `\0${ID}`) return null;
      if (!build)
        return `export { default } from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";`;
      root ??= await maplibreRoot(this);
      const worker = join(root, "src", "source", "worker.ts");
      const ref = this.emitFile({ type: "chunk", id: worker, name: MAPLIBRE_WORKER_CHUNK });
      return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
    },
    generateBundle(_options, bundle) {
      const problems = maplibreBundleProblems(bundle);
      if (problems.length)
        this.error(
          `MapLibre core is not emitted once (vite.config.ts maplibreWorker):\n  - ${problems.join("\n  - ")}`,
        );
      const mlt = mltProblems(bundle);
      if (mlt.length)
        this.error(
          `MapLibre's tiles are not MVT only (vite.config.ts maplibreWorker):\n  - ${mlt.join("\n  - ")}`,
        );
    },
  };
}

/** The maplibre-gl package folder (the one the console's catalog version installs). */
async function maplibreRoot(
  ctx: {
    resolve: (
      id: string,
      importer?: string,
      o?: { skipSelf?: boolean },
    ) => Promise<{ id: string } | null>;
  },
  importer?: string,
): Promise<string> {
  const worker = await ctx.resolve("maplibre-gl/dist/maplibre-gl-worker.mjs", importer, {
    skipSelf: true,
  });
  const root = worker?.id.replace(/[\\/]dist[\\/]maplibre-gl-worker\.mjs(?:\?.*)?$/, "");
  if (!root || root === worker?.id || !existsSync(join(root, "src", "source", "worker.ts")))
    throw new Error("maplibre-gl sources (src/index.ts, src/source/worker.ts) not found");
  return root;
}

/** MapLibre's TypeScript settings for its sources (its repo's tsconfig.json at the installed tag). */
const MAPLIBRE_TSCONFIG = {
  compilerOptions: { target: "es2022", useDefineForClassFields: false },
};

/**
 * staging / production builds need their API origin (`VITE_API_URL`): this file refuses to
 * build one without it. Development defaults to the local Encore API at runtime
 * (`resolveApiMode` in @academorix/api — not imported: this file runs in Node before the
 * workspace TS is built).
 */
function apiPolicy(env: Record<string, string>) {
  const appEnv = (env.VITE_APP_ENV ?? "").trim().toLowerCase();
  const strict = ["production", "prod", "staging", "stage"].includes(appEnv);
  if (strict && !(env.VITE_API_URL ?? "").trim())
    throw new Error(`VITE_APP_ENV=${appEnv} needs VITE_API_URL (the API origin).`);
}

/**
 * One copy of tailwind-variants (ACA-1974: two copies shipped ~110 KB raw of the same variant engine):
 * every import, from HeroUI and HeroUI Pro alike, resolves to the console's own catalog copy.
 * That copy is held at 3.x (pnpm-workspace.yaml, guarded by pnpm academorix check tailwind-variants): HeroUI Pro
 * passes a custom twMergeConfig when its text-shimmer loads, which 4.x throws on, so the Assistant
 * never opened while this alias followed @heroui/react 3.2.8's own pinned 4.0.2 (ACA-2378). HeroUI
 * 3.2.8 uses only tv, cn and cx, which 3.3.1 has. The console itself imports none. Returns undefined
 * (no alias) when the pnpm layout is not the expected one.
 */
function sharedTailwindVariants(): string | undefined {
  try {
    const own = realpathSync(
      fileURLToPath(new URL("./node_modules/tailwind-variants", import.meta.url)),
    );
    const entry = join(own, "dist", "index.js");
    return existsSync(entry) ? entry : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The long-lived vendor chunks, so a console deploy doesn't re-download the UI kit (the first
 * group of `output.codeSplitting`; it was `manualChunks` until the route sections joined it).
 */
function vendorChunk(id: string): string | undefined {
  // A whole English catalogue (≈1 MB), if anything imports one, is one chunk every translation's
  // shares (indexedCatalogs). The console itself loads its strings by namespace (functions/strings.function.ts).
  if (/[\\/]i18n[\\/]assets[\\/]lang[\\/]en\.json$/.test(id)) return "catalog-en";
  if (!id.includes("node_modules")) return undefined;
  // Match on the package path after the LAST node_modules/ — pnpm's store directory
  // names carry peer deps (`@heroui+react@3_react-aria@…`) and would match anything.
  const pkg = id.slice(id.lastIndexOf("node_modules/") + "node_modules/".length);
  // HeroUI Pro components get NO named chunk (they land with the routes that import them). Rolldown,
  // unlike Rollup, pulls the dependencies of a named chunk into it: a `pro-charts`, `pro-map`,
  // `pro-agenda` or `pro-chat` chunk then swallowed the core kit's Card, Chip, Button, Avatar... the
  // shell uses, and every screen loaded charts, MapLibre, the agenda and the chat kit whole
  // (about +440 KiB gzip in the first load, after the 16 Nov upgrade moved the build to Rolldown).
  // Pro's shared helpers (icons, utils) and the segment control are imported by the shell too:
  // their own chunk.
  if (/^@heroui-pro\/react\/dist\/(utils\/|components\/(icons\.js|segment\/))/.test(pkg))
    return "pro-core";
  // The core kit and the React Aria layers under it: long-lived, separately cached chunks.
  if (/^@heroui\/(react|styles)\/|^tailwind-(variants|merge)\//.test(pkg)) return "ui-kit";
  // react-aria imports react-stately, so they share a chunk (else a chunk cycle).
  if (pkg.startsWith("react-aria-components/")) return "aria-components";
  if (/^react-aria\/|^@react-aria\/|^react-stately\/|^@react-stately\//.test(pkg)) return "aria";
  // MapLibre gets no named chunk: the bundler's own split puts the modules the map and its worker
  // share in chunks both import, and nothing else (maplibreWorker, maplibreBundleProblems).
  if (pkg.startsWith("@internationalized/")) return "intl";
  if (/^@refinedev\/|^@tanstack\/|^lodash|^papaparse\/|^pluralize\/|^qs\//.test(pkg))
    return "refine";
  if (/^recharts\/|^d3-|^victory-vendor\//.test(pkg)) return "charts";
  // Motion is shared by the shell and several Pro components. Unassigned, Rollup puts it
  // in the first Pro chunk that needs it (the agenda), and the entry then statically
  // imports that whole chunk. Its own chunk keeps the agenda out of the initial load.
  if (/^(framer-motion|motion-dom|motion-utils)\//.test(pkg)) return "motion";
  return undefined;
}

/** The small lazy modules of one route section (`route-<section>`), never a first-load module. */
const sectionChunk = routeSectionChunks(
  fileURLToPath(new URL("./src/main.tsx", import.meta.url)),
  fileURLToPath(new URL("./src/app/router.tsx", import.meta.url)),
);

export default defineConfig(({ mode }) => {
  const viteEnv = loadEnv(mode, process.cwd(), "VITE_");
  apiPolicy(viteEnv);
  // Dev tools (R1-07; owner, 26 Nov): development, staging and preview builds carry the drawer; a
  // production build defines `__DEV_TOOLS__` as false, so the sign-in page's import of it folds
  // away, and its strings leave the catalogues (src/build/dev-tools.plugin.ts, scripts/no-dev-tools-in-prod.mjs).
  const devTools = devToolsBuild(viteEnv.VITE_APP_ENV);
  const tailwindVariants = sharedTailwindVariants();
  // The id this build runs as and writes into `version.json`, so an open tab can tell a newer build is live
  // (ACA-2936, src/build/build-id.plugin.ts).
  const thisBuildId = buildId(process.env);
  return {
    // The desktop app's own code (menu, first-run welcome, keychain sign-in, shell sockets, window
    // feel, desktop strings) ships in the desktop app's build only, the one Tauri's CLI runs
    // (src/build/desktop.plugin.ts); in the web console its imports fold away (scripts/no-desktop-in-web.mjs).
    define: {
      __DEV_TOOLS__: JSON.stringify(devTools),
      __DESKTOP__: JSON.stringify(desktopBuild(process.env)),
      __BUILD_ID__: JSON.stringify(thisBuildId),
    },
    plugins: [
      versionFile(thisBuildId),
      consoleCatalogs(devTools),
      encoreClientBinds(),
      ariaLocales(),
      // papaparse is dropped while nothing reads it (Refine's unused CSV hooks import it; src/build/side-effect-free.plugin.ts).
      sideEffectFree(),
      maplibreWorker(),
      // The route-section map is built once per build; watch mode rebuilds it (ACA-2021).
      { name: "route-sections-reset", buildStart: () => sectionChunk.reset() },
      react(),
      // After consoleCatalogs: the Website editor's strings leave the catalogues for a lazy part.
      catalogParts(
        fileURLToPath(new URL("../../../packages/figentra/i18n/assets/lang", import.meta.url)),
      ),
      // After catalogParts: it reads the English module as catalogParts leaves it.
      indexedCatalogs(devTools),
      // The strings the console loads, by namespace: a small shell (English's preloaded with the
      // page) and route namespaces each lazy module waits for (src/build/catalog-namespaces.plugin.ts).
      consoleStrings({
        root: fileURLToPath(new URL("../../..", import.meta.url)),
        catalog: (lang) => finalCatalog(lang, devTools),
      }),
      // Which chunks are one language's strings, for packages/academorix/cli/src/core/scripts/check/console-bundle-budget.script.mjs (never deployed),
      // and which of the deploy's public build variables this build had (booleans only; the budget fails
      // a keyless measurement in CI). The list is read for its NAMES only: the build never fills a value.
      bundleMeta(
        fileURLToPath(new URL("./node_modules/.cache/console-bundle/chunks.json", import.meta.url)),
        buildRecord(
          viteEnv,
          deployEnvNames(
            fileURLToPath(
              new URL(
                "../../../packages/academorix/cli/src/config/ci/console-deploy-env.json",
                import.meta.url,
              ),
            ),
          ),
        ),
      ),
      // HeroUI Pro's CSS for the components the console uses only (src/build/heroui-pro-css.json, generated
      // and checked by scripts/heroui-pro-css.mjs): `@heroui-pro/react/css` in src/styles/styles.css resolves
      // to that subset of Pro's compiled sheet. Fails the build when the list is out of date.
      heroUiProCss({
        consoleDir: fileURLToPath(new URL(".", import.meta.url)),
        repoRoot: fileURLToPath(new URL("../../..", import.meta.url)),
        listFile: fileURLToPath(new URL("./src/build/heroui-pro-css.json", import.meta.url)),
        outFile: fileURLToPath(
          new URL("./node_modules/.cache/heroui-pro-css/heroui-pro.css", import.meta.url),
        ),
      }),
      tailwindcss(),
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: "auto",
        manifest: {
          name: "Academorix Console",
          short_name: "Academorix",
          description:
            "The academy console — structure, seasons, athletes, teams, schedule and finance.",
          start_url: "/",
          scope: "/",
          display: "standalone",
          // Night (#090b08, --night in @academorix/brand/tokens.css): the console's default ground.
          background_color: "#090b08",
          theme_color: "#090b08",
          // Icons from the Academorix brand kit (assets/icons), copied into public/.
          icons: [
            { src: "/favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
            { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
            { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
            {
              src: "/icon-maskable-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        workbox: {
          // App shell only — network first, so a deploy is picked up on the next load. index.html
          // is NOT precached (a precached shell outlived deploys and pointed at deleted chunks);
          // navigations go to the network and fall back to the last copy only when offline.
          // API responses are never cached (the console always reads live data).
          navigateFallback: null,
          // sw-guard.js first: a worker installed on an ops / API host removes itself.
          // Web push: show and open notifications (row 11.17, public/push-sw.js).
          importScripts: ["/sw-guard.js", "/push-sw.js"],
          globPatterns: ["**/*.{js,css,svg,woff2,png,ico}"],
          globIgnores: ["**/sw-guard.js", "**/push-sw.js"],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: ({ request }) => request.mode === "navigate",
              handler: "NetworkFirst",
              // No network timeout: a slow network must not get the last (possibly stale) shell;
              // the cached copy is used only when the request fails (offline).
              // ACA-2952 v1: only a page (200) is kept. Workbox's default also keeps status 0, which
              // is how a navigation's redirect reaches the worker (an opaque redirect): an old link's
              // one redirect (`/reset-password?token=…` → the fragment form) must never be stored
              // under its address in Cache Storage.
              options: { cacheName: "console-shell", cacheableResponse: { statuses: [200] } },
            },
          ],
        },
        devOptions: { enabled: false },
      }),
    ],
    resolve: {
      // Structure Wave D: workspace packages resolve to src/ (cbc6fc6270:docs/plans/structure-v2.md).
      conditions: ["academorix-source", ...defaultClientConditions],
      alias: [
        { find: "@", replacement: fileURLToPath(new URL("./src", import.meta.url)) },
        // Exact match: `tailwind-variants/lite` and `/config` keep their own files (ACA-2021); a
        // string key would also rewrite them to `dist/index.js/<sub>`.
        ...(tailwindVariants
          ? [{ find: /^tailwind-variants$/, replacement: tailwindVariants }]
          : []),
        // Pro's CodeBlock (pulled in by ChatTool) wants the optional `shiki` peer; the console
        // renders no highlighted code, so it gets a stub and plain text (src/functions/no-shiki.function.ts).
        {
          find: "shiki",
          replacement: fileURLToPath(
            new URL("./src/functions/no-shiki.function.ts", import.meta.url),
          ),
        },
        // `qs` (Refine's URL parsing) is the only browser importer of `side-channel`, which links
        // object-inspect, get-intrinsic and ten more modules for an `assert` error qs never raises.
        {
          find: "side-channel",
          replacement: fileURLToPath(
            new URL("./src/functions/side-channel-lite.function.cjs", import.meta.url),
          ),
        },
      ],
      // @academorix/api carries its own dev copies of react / react-query: one instance only,
      // so its hooks share the console's QueryClientProvider.
      // @academorix/forms and /analytics carry dev copies of HeroUI + @internationalized/date:
      // resolve one instance (React Aria contexts and CalendarDate must be shared).
      dedupe: [
        "react",
        "react-dom",
        "@tanstack/react-query",
        "@heroui/react",
        "@internationalized/date",
      ],
    },
    server: { port: 3200, strictPort: true },
    preview: { port: 3200, strictPort: true },
    build: {
      target: "es2022",
      sourcemap: true,
      // Images and fonts stay files, never base64 in a script or the first-load stylesheet. An
      // inlined PNG grows by a third, does not compress, and downloads with the chunk that imports
      // it even when it is never shown (the appearance editor's ten colour swatches, ~32 KiB gzip,
      // rode in the entry chunk). The @fontsource faces are split by unicode-range so a browser
      // fetches only the subsets a page uses; the small ones (Greek extended, each weight, woff and
      // woff2) sat in the entry stylesheet as ~59 KiB gzip. As files they load when shown and the
      // service worker precaches them.
      assetsInlineLimit: (file) =>
        /\.(png|jpe?g|webp|avif|gif|woff2?)$/i.test(file) ? false : undefined,
      rollupOptions: {
        output: {
          // Three groups, in order: the vendor chunks above, the shared icons, then the small
          // lazy route modules by section (src/build/route-sections.plugin.ts). `codeSplitting` replaces
          // `manualChunks`.
          codeSplitting: {
            groups: [
              { name: (id: string) => vendorChunk(id) ?? null, debugName: "vendor" },
              // The icons two or more chunks share, in one chunk (27 Nov: 57 files of a few
              // hundred bytes each became one; the total fell ~42 KiB gzip, the first load ~13).
              // An icon one chunk uses stays in that chunk. Only icon modules move (no React).
              {
                name: "icons",
                test: /[\\/]node_modules[\\/]@gravity-ui[\\/]icons[\\/]/,
                minShareCount: 2,
                includeDependenciesRecursively: false,
                debugName: "shared-icons",
              },
              {
                name: (id: string, ctx: { getModuleInfo: ModuleGraph }) =>
                  sectionChunk(id, (other) => ctx.getModuleInfo(other)),
                debugName: "route-sections",
                // Only the modules a section owns move: plumbing and first-load modules stay.
                includeDependenciesRecursively: false,
                // Raw bytes: about 60 KiB gzip a group. A module this large is a feature of its own.
                maxSize: 240 * 1024,
                maxModuleSize: 48 * 1024,
              },
              // The small modules the shared packages give the console (web-ui, console-kit: the states,
              // notices, KPI parts, AI labels ...) that two or more chunks share, in one chunk. Left to the
              // default split each is a file of its own (about two dozen of 0.1 to 2 KiB gzip, each with its
              // own header and import lines, after the ACA-2653 R1 move out of the console's src, where
              // Rolldown had put them with the rest of `platform`). A module one chunk uses stays in that
              // chunk; only modules of these two packages' src move (no dependency, no React vendor code).
              {
                name: "shared-parts",
                test: /[\\/]packages[\\/](platform[\\/](web-ui|console-kit))[\\/]src[\\/]/,
                minShareCount: 2,
                includeDependenciesRecursively: false,
                debugName: "shared-parts",
              },
            ],
          },
        },
      },
    },
  };
});
