import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig, type Plugin } from "vite";

/*
 * Academorix Oversight: a static SPA. This beta build reads sample data from the fixture adapter
 * of @academorix/oversight-api; each domain moves to the real API with its own switch
 * (`VITE_OVERSIGHT_DATA_<DOMAIN>=http`, src/lib/backend.ts), and nothing here changes.
 */

/**
 * MapLibre's worker as a chunk of the main build, as in the console (apps/console/vite.config.ts):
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

export default defineConfig({
  plugins: [react(), tailwindcss(), maplibreWorker()],
  resolve: {
    // Workspace packages resolve to src/ (docs/plans/structure-v2.md).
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
    // A public demo address: no source maps are published.
    sourcemap: false,
    // Fonts stay files (as in the console): a face downloads when a glyph of it is shown instead of
    // riding in the entry stylesheet as base64.
    assetsInlineLimit: (file) =>
      /\.(png|jpe?g|webp|avif|gif|woff2?)$/i.test(file) ? false : undefined,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // MapLibre's shared core: one chunk imported by both the map and its worker. It must
          // import nothing else, or the worker would load app code.
          if (id.includes("maplibre-gl/dist/maplibre-gl-shared")) return "maplibre-shared";
          // The English catalogue (about 530 KB, the words of every screen and the fallback of every
          // other language) is its own long-lived chunk, as in the console ("catalog-en"): a deploy
          // that changes no words keeps it cached, and the entry stays small. It is still part of the
          // first load: nothing can be drawn without the words (`ui.md` 5g.13: no raw key, no shift).
          if (/[\\/]i18n[\\/]locales[\\/]en[\\/]oversight\.json$/.test(id)) return "catalog-en";
          return undefined;
        },
      },
    },
  },
});
