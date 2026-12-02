import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig, loadEnv } from "vite";

/*
 * The ops console (ADR-0015): a static SPA served by its Worker (src/worker/index.ts), which proxies
 * `/api/*` to the Encore API. In development Vite does the same against `VITE_API_URL` (default
 * the local Encore API), host-only cookies included, so the page only ever calls its own origin.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const target = (env.VITE_API_URL ?? "").trim() || "http://localhost:4000";
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      // Structure Wave D: workspace packages resolve to src/ (cbc6fc6270:docs/plans/structure-v2.md).
      conditions: ["academorix-source", ...defaultClientConditions],
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
      // One React / react-query / HeroUI instance across the workspace packages.
      dedupe: ["react", "react-dom", "@tanstack/react-query", "@heroui/react"],
    },
    server: {
      port: 3300,
      strictPort: true,
      proxy: {
        "/api": {
          target,
          rewrite: (p) => p.replace(/^\/api/, ""),
          cookieDomainRewrite: "",
        },
      },
    },
    preview: { port: 3300, strictPort: true },
    build: { target: "es2022", sourcemap: true },
  };
});
