import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig, loadEnv, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

import { isAriaModule, keepLocales } from "./build/aria-locales.ts";
import { indexCatalog, indexedModule } from "./build/catalog-index.ts";
import { catalogParts, withoutParts } from "./build/catalog-parts.ts";
import {
  dropSameAsSource,
  onlyDeferred,
  pruneCatalog,
  reachableForeign,
  readSources,
  withoutDeferred,
  type DeferredNamespace,
} from "./build/catalog-prune.ts";
import { isEncoreClient, stripServiceBinds } from "./build/encore-binds.ts";

/*
 * The academy console: a static SPA. Deployed later as Cloudflare Workers static assets
 * (wrangler.jsonc, SPA fallback) and wrapped by Tauri v2 for desktop; installable PWA.
 */
/**
 * The shared en / ar / ru catalogues without the mobile and operator strings console code can't
 * reach (`build/catalog-prune.mjs`): ~20% of every catalogue, and en loads with the first page.
 */
const localeFile = (lang: string) =>
  fileURLToPath(new URL(`../../packages/figentra/i18n/locales/${lang}.json`, import.meta.url));
const readLocale = (lang: string) =>
  JSON.parse(readFileSync(localeFile(lang), "utf8")) as Record<string, string>;

let consoleReach: ReturnType<typeof reachableForeign> | null = null;
/** The mobile / operator keys console code can reach (computed once per process). */
function reachable() {
  consoleReach ??= reachableForeign(
    readSources([
      fileURLToPath(new URL("./src", import.meta.url)),
      fileURLToPath(new URL("../../packages", import.meta.url)),
    ]),
  );
  return consoleReach;
}

function consoleCatalogs(): Plugin {
  let en: Record<string, string> | null = null;
  return {
    name: "academorix:console-catalogs",
    enforce: "pre",
    // `virtual:console-i18n/<ns>-<locale>`: one deferred namespace of one language, its own chunk.
    resolveId(id) {
      return id.startsWith("virtual:console-i18n/") ? `\0${id}` : null;
    },
    load(id) {
      const m = /^\0virtual:console-i18n\/(help|story)-(en|ar|ru)$/.exec(id);
      if (!m) return null;
      const ns = m[1] as DeferredNamespace;
      this.addWatchFile(localeFile(m[2]!));
      const strings = onlyDeferred(readLocale(m[2]!), ns);
      if (m[2] === "en") return `export default ${JSON.stringify(strings)};`;
      // A translation's values in the order of the English chunk it is always loaded with
      // (`useDeferredCatalog` fetches English too; build/catalog-index.ts).
      this.addWatchFile(localeFile("en"));
      const enKeys = Object.keys(onlyDeferred(readLocale("en"), ns));
      return indexedModule(`virtual:console-i18n/${ns}-en`, indexCatalog(strings, enKeys));
    },
    transform(code, id) {
      const lang = /[\\/]i18n[\\/]locales[\\/](en|ar|ru)\.json$/.exec(id)?.[1];
      if (!lang) return null;
      const reach = reachable();
      // The help and story strings ride in their own chunks (`virtual:console-i18n/*`).
      const catalog = withoutDeferred(pruneCatalog(JSON.parse(code), reach));
      if (lang === "en") return { code: JSON.stringify(catalog), map: null };
      // A translation drops what is word for word the English text: English is every key's fallback.
      en ??= JSON.parse(readFileSync(id.replace(/(ar|ru)\.json$/, "en.json"), "utf8"));
      return { code: JSON.stringify(dropSameAsSource(catalog, en!)), map: null };
    },
  };
}

/**
 * The ar / ru catalogues as values in the English key order (build only; `build/catalog-index.ts`):
 * the keys were over a third of each file (~110 KiB gzip apiece). An import of `ar.json` /
 * `ru.json` resolves to a module that imports the English catalogue the entry already loaded and
 * rebuilds the same object the plugins above would have produced. buildEnd checks that the English
 * module really has the keys, in the order, the values were laid out against.
 */
function indexedCatalogs(): Plugin {
  // The chunk is named after the last segment: `ar-<hash>.js`, as before.
  const PREFIX = "\0virtual:console-catalog/";
  const final = (lang: "en" | "ar" | "ru") => {
    // The same steps as consoleCatalogs then catalogParts.
    const catalog = withoutDeferred(pruneCatalog(readLocale(lang), reachable()));
    return withoutParts(lang === "en" ? catalog : dropSameAsSource(catalog, readLocale("en")));
  };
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
      if (source.startsWith("\0") || !/(?:^|[\\/])(?:ar|ru)\.json$/.test(source)) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      const lang = resolved && /[\\/]i18n[\\/]locales[\\/](ar|ru)\.json$/.exec(resolved.id)?.[1];
      // Side-effect free: an import nothing reads (ACADEMORIX_CATALOGS) is still dropped.
      return lang ? { id: `${PREFIX}${lang}`, moduleSideEffects: false } : null;
    },
    async load(id) {
      if (!id.startsWith(PREFIX)) return null;
      const lang = id.slice(PREFIX.length) as "ar" | "ru";
      if (!enId) {
        const en = await this.resolve(
          "@academorix/i18n/locales/en.json",
          fileURLToPath(new URL("./src/lib/i18n.tsx", import.meta.url)),
        );
        if (!en) throw new Error("@academorix/i18n/locales/en.json did not resolve");
        enId = en.id;
      }
      laidOut ??= Object.keys(final("en"));
      return indexedModule(enId, indexCatalog(final(lang), laidOut));
    },
    // After catalogParts: what the English module finally holds.
    transform(code, id) {
      if (/[\\/]i18n[\\/]locales[\\/]en\.json$/.test(id)) built = Object.keys(JSON.parse(code));
      return null;
    },
    buildEnd(error) {
      if (error || !laidOut) return;
      if (!built || built.length !== laidOut.length || built.some((k, i) => k !== laidOut![i]))
        this.error("ar / ru were laid out against other English keys than the en module holds");
    },
  };
}

/**
 * The generated Encore client without its per-method `.bind(this)` lines (~8 KiB gzip of the first
 * load; `build/encore-binds.ts`). The console only ever calls the methods on their service client.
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
 * React Aria's built-in strings in the console's languages only (en / ar / ru;
 * `build/aria-locales.ts`): the other 31 locales were never read.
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
 * only: the map and its worker both import `maplibre-gl-shared.mjs` (~500 KB raw). Built with
 * `?worker&url`, the worker is a separate bundle with its own copy of that shared code (~140 KiB
 * gzip twice). Emitted here as a chunk, it imports the same `maplibre-shared` chunk the map uses
 * (see manualChunks), and MapLibre starts it as a module worker. Dev keeps Vite's `?worker&url`.
 */
function maplibreWorker(): Plugin {
  const ID = "virtual:maplibre-worker-url";
  let build = false;
  return {
    name: "academorix:maplibre-worker",
    configResolved(c) {
      build = c.command === "build";
    },
    resolveId(id) {
      return id === ID ? `\0${ID}` : null;
    },
    async load(id) {
      if (id !== `\0${ID}`) return null;
      if (!build)
        return `export { default } from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";`;
      const worker = await this.resolve("maplibre-gl/dist/maplibre-gl-worker.mjs");
      if (!worker) throw new Error("maplibre-gl-worker.mjs not found");
      const ref = this.emitFile({ type: "chunk", id: worker.id, name: "maplibre-gl-worker" });
      return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
    },
  };
}

/**
 * HeroUI Pro components → chunk. Heavy, route-specific groups get a named chunk; anything
 * unlisted is left to Rollup (it lands with the routes that import it, or a shared chunk).
 */
const PRO_GROUP: Readonly<Record<string, string>> = {
  agenda: "pro-agenda",
  ...Object.fromEntries(
    [
      "area-chart",
      "bar-chart",
      "composed-chart",
      "line-chart",
      "pie-chart",
      "radar-chart",
      "radial-chart",
      "chart-tooltip",
      // The analytics kit: KPI imports the area chart (recharts), so it and its parts travel
      // with the charts — only routes that show figures load them, never the shell.
      "kpi",
      "kpi-group",
      "trend-chip",
      "number-value",
      "widget",
    ].map((c) => [c, "pro-charts"]),
  ),
  ...Object.fromEntries(
    [
      "chain-of-thought",
      "chat-attachment",
      "chat-conversation",
      "chat-list-view",
      "chat-loader",
      "chat-message",
      "chat-message-actions",
      "chat-source",
      "chat-tool",
      "prompt-input",
      "prompt-suggestion",
      "text-shimmer",
    ].map((c) => [c, "pro-chat"]),
  ),
  ...Object.fromEntries(
    ["rich-text-editor", "markdown", "code-block"].map((c) => [c, "pro-editor"]),
  ),
  "data-grid": "pro-data-grid",
  kanban: "pro-kanban",
  map: "pro-map",
  "emoji-picker": "pro-emoji",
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

export default defineConfig(({ mode }) => {
  apiPolicy(loadEnv(mode, process.cwd(), "VITE_"));
  return {
    plugins: [
      consoleCatalogs(),
      encoreClientBinds(),
      ariaLocales(),
      maplibreWorker(),
      react(),
      // After consoleCatalogs: the Website editor's strings leave the catalogues for a lazy part.
      catalogParts(fileURLToPath(new URL("../../packages/figentra/i18n/locales", import.meta.url))),
      // After catalogParts: it reads the English module as catalogParts leaves it.
      indexedCatalogs(),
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
              options: { cacheName: "console-shell" },
            },
          ],
        },
        devOptions: { enabled: false },
      }),
    ],
    resolve: {
      // Structure Wave D: workspace packages resolve to src/ (docs/plans/structure-v2.md).
      conditions: ["academorix-source", ...defaultClientConditions],
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
        // Pro's CodeBlock (pulled in by ChatTool) wants the optional `shiki` peer; the console
        // renders no highlighted code, so it gets a stub and plain text (src/lib/no-shiki.ts).
        shiki: fileURLToPath(new URL("./src/lib/no-shiki.ts", import.meta.url)),
      },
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
          // Long-lived vendor chunks, so a console deploy doesn't re-download the UI kit.
          manualChunks(id) {
            // The English catalogue (≈1 MB, the fallback for every key) is statically imported by the
            // entry: its own chunk keeps the entry small; it still loads with the first page.
            if (/[\\/]i18n[\\/]locales[\\/]en\.json$/.test(id)) return "catalog-en";
            if (!id.includes("node_modules")) return undefined;
            // Match on the package path after the LAST node_modules/ — pnpm's store directory
            // names carry peer deps (`@heroui+react@3_react-aria@…`) and would match anything.
            const pkg = id.slice(id.lastIndexOf("node_modules/") + "node_modules/".length);
            // HeroUI Pro is split by component group, not forced into the kit: the agenda, charts,
            // chat, data grid… each land in their own chunk and load with the route that uses
            // them (a Pro component imports the core kit; the kit never imports Pro).
            // Pro's shared helpers (icons, utils) and the segment control are imported by the shell
            // too: their own chunk, else Rollup folds them into a group chunk (data grid, agenda)
            // and the entry has to load that whole chunk to reach them.
            if (/^@heroui-pro\/react\/dist\/(utils\/|components\/(icons\.js|segment\/))/.test(pkg))
              return "pro-core";
            const pro = /^@heroui-pro\/react\/dist\/components\/([^/]+)/.exec(pkg);
            if (pro) return PRO_GROUP[pro[1]!] ?? undefined;
            // The core kit and the React Aria layers under it: long-lived, separately cached chunks.
            if (/^@heroui\/(react|styles)\/|^tailwind-(variants|merge)\//.test(pkg))
              return "ui-kit";
            // react-aria imports react-stately, so they share a chunk (else a chunk cycle).
            if (pkg.startsWith("react-aria-components/")) return "aria-components";
            if (/^react-aria\/|^@react-aria\/|^react-stately\/|^@react-stately\//.test(pkg))
              return "aria";
            // MapLibre's shared core: one chunk imported by both the map and its worker (see
            // maplibreWorker). It must import nothing else, or the worker would load app code.
            if (pkg.startsWith("maplibre-gl/dist/maplibre-gl-shared")) return "maplibre-shared";
            if (pkg.startsWith("@internationalized/")) return "intl";
            if (/^@refinedev\/|^@tanstack\/|^lodash|^papaparse\/|^pluralize\/|^qs\//.test(pkg))
              return "refine";
            if (/^recharts\/|^d3-|^victory-vendor\//.test(pkg)) return "charts";
            // Motion is shared by the shell and several Pro components. Unassigned, Rollup puts it
            // in the first Pro chunk that needs it (the agenda), and the entry then statically
            // imports that whole chunk. Its own chunk keeps the agenda out of the initial load.
            if (/^(framer-motion|motion-dom|motion-utils)\//.test(pkg)) return "motion";
            return undefined;
          },
        },
      },
    },
  };
});
