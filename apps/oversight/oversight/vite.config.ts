import { execFileSync } from "node:child_process";
import { readdirSync, rmSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig, loadEnv, type Plugin } from "vite";

import { isDemoPublicFile } from "./scripts/dist-rules.mjs";
import { reachedFiles } from "./scripts/chunk-reach.mjs";
import {
  catalogueForMode,
  isCatalogueFile,
  isEnglishCatalogueFile,
} from "./scripts/mode-catalogue.mjs";
import {
  catalogueLanguages,
  oversightStrings,
  stringsChunkName,
} from "./src/build/catalogue-strings.plugin.ts";

/*
 * Academorix Oversight: a static SPA. `VITE_OVERSIGHT_MODE=demo` (the default for now) is the beta: it reads
 * sample data from the fixture adapter of @academorix/oversight-api and carries the Demo menu and the beta
 * pages. `VITE_OVERSIGHT_MODE=production` is the real front end: only the HTTP adapter, none of the demo's
 * code or words (README "Production mode"). Each domain of a demo build may still move to the real API with its
 * own switch (`VITE_OVERSIGHT_DATA_<DOMAIN>=http`, src/functions/backend.function.ts), and nothing here changes.
 */

/** The build's id for support: the commit's short id (CI sets it), else this checkout's, else `dev`. */
function buildIdOf(env: Record<string, string | undefined>): string {
  const given = env.VITE_OVERSIGHT_BUILD_ID || env.OVERSIGHT_BUILD_ID || env.GITHUB_SHA;
  if (given) return given.slice(0, 12);
  try {
    return execFileSync("git", ["rev-parse", "--short=12", "HEAD"], {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return "dev";
  }
}

/**
 * The catalogue of the build's mode (`scripts/mode-catalogue.mjs`): a production build puts the `@production`
 * wording under its key and drops the demo's own words, a demo build drops the `@production` keys. It rewrites
 * each `locales/<code>/oversight.json` before Vite turns the JSON into a module, so the words a mode does not
 * use are never in its chunks (and `check-no-fixtures --dist` fails a production build that still holds them).
 */
function modeCatalogue(mode: "demo" | "production"): Plugin {
  return {
    name: "academorix:mode-catalogue",
    enforce: "pre",
    transform(code, id) {
      if (!isCatalogueFile(id)) return null;
      return {
        code: JSON.stringify(catalogueForMode(JSON.parse(code) as Record<string, string>, mode)),
        map: null,
      };
    },
  };
}

/**
 * A production build ships none of the demo's sample files from `public/` (the sample authorities' crests and the
 * sample portraits: `scripts/dist-rules.mjs` lists them, and `check-no-fixtures --dist` fails a production build
 * that still holds one). Vite copies `public/` whole, so they are removed from the output when it is written.
 */
function pruneDemoPublicFiles(): Plugin {
  let root = "";
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [path];
    });
  return {
    name: "academorix:prune-demo-public-files",
    apply: "build",
    configResolved(c) {
      root = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      try {
        for (const path of walk(root))
          if (isDemoPublicFile(relative(root, path).split("\\").join("/")))
            rmSync(path, { force: true });
      } catch {
        /* no output folder (a build that failed earlier): nothing to prune */
      }
    },
  };
}

/**
 * Leaves out the chunks and stylesheets nothing in the build refers to. A branch the mode proves dead (the demo's
 * fixture adapter and the academy-side sample pages in a production build) can leave its dynamic-import target
 * behind as a chunk no file loads: it is never downloaded, but it counts in the build's total, and the demo's words
 * and sample data stay in the output folder (`check-no-fixtures --dist` reads the folder). A file is kept when the
 * page, an entry chunk or a kept chunk holds its file name (an import, the preload list, a worker URL), so a chunk
 * that any route loads stays, whatever the way it is named.
 */
function pruneUnreachableChunks(): Plugin {
  return {
    name: "academorix:prune-unreachable-chunks",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const html = bundle["index.html"];
      // Without the page the roots are unknown: leave everything in rather than guess.
      if (!html || html.type !== "asset") return;
      const texts = new Map<string, string>();
      for (const [key, file] of Object.entries(bundle)) {
        if (!/\.(?:js|css)$/.test(key)) continue;
        texts.set(
          key,
          file.type === "chunk"
            ? file.code
            : typeof file.source === "string"
              ? file.source
              : Buffer.from(file.source).toString(),
        );
      }
      const entries = Object.entries(bundle).flatMap(([key, file]) =>
        file.type === "chunk" && file.isEntry ? [key] : [],
      );
      const reached = reachedFiles(texts, entries, [String(html.source)]);
      for (const key of texts.keys()) if (!reached.has(key)) delete bundle[key];
    },
  };
}

/**
 * The build id in the page (`<meta name="oversight-build">`, for support to read from a screenshot or a saved
 * page) and as `dist/build.json` (`{ id, mode }`, never cached: the Worker serves it with `no-store`).
 */
function buildInfo(id: string, mode: "demo" | "production"): Plugin {
  return {
    name: "academorix:build-info",
    transformIndexHtml: (html) => html.replaceAll("__BUILD_ID__", id),
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "build.json",
        source: `${JSON.stringify({ id, mode })}\n`,
      });
    },
  };
}

/**
 * MapLibre's worker as a chunk of the main build, as in the console (apps/academorix/console/vite.config.ts):
 * the map and its worker share one `maplibre-shared` chunk, and MapLibre starts the worker as a
 * module worker. Dev keeps Vite's `?worker&url`.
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

/** The repository root: the i18n package's catalogues and the workspace packages are read from it. */
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

export default defineConfig(({ mode: viteMode }) => {
  // The same variables Vite bakes into `import.meta.env` (files and the process environment).
  const env = { ...loadEnv(viteMode, process.cwd(), "VITE_"), ...process.env };
  const appMode = env.VITE_OVERSIGHT_MODE === "production" ? "production" : "demo";
  const buildId = buildIdOf(env);
  // Vite reads its `VITE_` variables from the process after this function returns: the id reaches
  // `import.meta.env` (lib/config.ts) the way a variable set by the caller would.
  process.env.VITE_OVERSIGHT_BUILD_ID = buildId;
  const languages = catalogueLanguages(REPO_ROOT);
  return {
    plugins: [
      modeCatalogue(appMode),
      // The strings in two parts (the core the first screen paints with, the rest each lazy screen waits for):
      // src/build/catalogue-strings.plugin.ts, functions/strings.function.ts.
      oversightStrings({ root: REPO_ROOT, mode: appMode, languages }),
      react(),
      tailwindcss(),
      maplibreWorker(),
      buildInfo(buildId, appMode),
      pruneUnreachableChunks(),
      ...(appMode === "production" ? [pruneDemoPublicFiles()] : []),
    ],
    resolve: {
      // Workspace packages resolve to src/ (cbc6fc6270:docs/plans/structure-v2.md).
      conditions: ["academorix-source", ...defaultClientConditions],
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
      // One React / react-query / HeroUI instance across the workspace packages.
      dedupe: ["react", "react-dom", "@tanstack/react-query", "@heroui/react"],
    },
    server: { port: 3400, strictPort: true },
    preview: { port: 3400, strictPort: true },
    worker: { format: "es" },
    build: {
      target: "es2022",
      // The demo address and the authority hosts are public: no source maps are published.
      sourcemap: false,
      // Fonts stay files (as in the console): a face downloads when a glyph of it is shown instead of
      // riding in the entry stylesheet as base64.
      assetsInlineLimit: (file) =>
        /\.(png|jpe?g|webp|avif|gif|woff2?)$/i.test(file) ? false : undefined,
      rollupOptions: {
        output: {
          // A language's strings are `assets/strings-<part>-<language>-<hash>.js`: the bundle budget tells them
          // from code by that name (packages/academorix/cli/.../oversight-bundle-budget.script.mjs).
          chunkFileNames: (chunk) =>
            stringsChunkName(chunk, languages) ?? "assets/[name]-[hash].js",
          manualChunks(id) {
            // MapLibre's shared core: one chunk imported by both the map and its worker. It must
            // import nothing else, or the worker would load app code.
            if (id.includes("maplibre-gl/dist/maplibre-gl-shared")) return "maplibre-shared";
            // Nothing imports a whole catalogue file any more: the strings load in two parts
            // (src/build/catalogue-strings.plugin.ts). If one ever does, English's (about 530 KB) is its own
            // long-lived chunk, "catalog-en", as in the console, and not part of the entry. The rule once
            // named `i18n/locales/en`, a folder the files had left (they are in `assets/lang/en`), so it
            // matched nothing; `isEnglishCatalogueFile` is held to the real path by a test.
            if (isEnglishCatalogueFile(id)) return "catalog-en";
            return undefined;
          },
        },
      },
    },
  };
});
