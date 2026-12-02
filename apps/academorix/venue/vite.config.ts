import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig, loadEnv } from "vite";

/*
 * Venue by Academorix (ADR 0079): a static SPA that lives under `/venue/` on every console host, so its assets are
 * `/venue/assets/…` and never collide with the console's `/assets/…`. In production the console Worker forwards
 * `/venue` and `/venue/*` to this app's own Worker through a service binding (R4, wrangler.jsonc); the build is written under
 * `dist/venue/` so that Worker's assets answer `/venue/assets/…`; the page calls the API the way
 * the console does (the shared web factory, `@academorix/api/http/web`). In development Vite serves the app on its
 * own port under the same base and proxies `/api` to `VITE_API_URL` (default: the local Encore API), host-only
 * cookies included.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const appEnv = (env.VITE_APP_ENV ?? "").trim().toLowerCase();
  const strict = ["production", "prod", "staging", "stage"].includes(appEnv);
  // A staging or production build needs its API origin: refuse to build one without it (the runtime shows the
  // same reason as a state of the page, `CONFIG_ERROR`).
  if (strict && !(env.VITE_API_URL ?? "").trim())
    throw new Error(`VITE_APP_ENV=${appEnv} needs VITE_API_URL (the API origin).`);
  const target = (env.VITE_API_URL ?? "").trim() || "http://localhost:4000";
  return {
    base: "/venue/",
    plugins: [react(), tailwindcss()],
    resolve: {
      // Workspace packages resolve to src/ (the `academorix-source` export condition).
      conditions: ["academorix-source", ...defaultClientConditions],
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
      // One React / react-query / HeroUI instance across the workspace packages.
      dedupe: ["react", "react-dom", "@tanstack/react-query", "@heroui/react", "react-router"],
    },
    server: {
      port: 3400,
      strictPort: true,
      proxy: {
        "/api": {
          target,
          rewrite: (p) => p.replace(/^\/api/, ""),
          cookieDomainRewrite: "",
        },
      },
    },
    preview: { port: 3400, strictPort: true },
    // `dist/venue/`: the Worker's assets mirror the public address (wrangler.jsonc, `html_handling: none`).
    build: { target: "es2022", sourcemap: true, outDir: "dist/venue", emptyOutDir: true },
  };
});
