import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

/*
 * The academy console: a static SPA. Deployed later as Cloudflare Workers static assets
 * (wrangler.jsonc, SPA fallback) and wrapped by Tauri v2 for desktop; installable PWA.
 */
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "auto",
      manifest: {
        name: "Academorix Console",
        short_name: "Academorix",
        description: "The academy console — structure, seasons, athletes, teams, schedule and finance.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#0c0e0a",
        theme_color: "#0c0e0a",
        icons: [
          { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
          { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
        ],
      },
      workbox: {
        // App shell only — network first, so a deploy is picked up on the next load.
        // API responses are never cached (the console always reads live data).
        navigateFallback: "/index.html",
        globPatterns: ["**/*.{js,css,html,svg,woff2}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === "navigate",
            handler: "NetworkFirst",
            options: { cacheName: "console-shell", networkTimeoutSeconds: 3 },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    // @academorix/api carries its own dev copies of react / react-query: one instance only,
    // so its hooks share the console's QueryClientProvider.
    dedupe: ["react", "react-dom", "@tanstack/react-query"],
  },
  server: { port: 3200, strictPort: true },
  preview: { port: 3200, strictPort: true },
  build: {
    target: "es2022",
    sourcemap: true,
    rollupOptions: {
      output: {
        // Long-lived vendor chunks, so a console deploy doesn't re-download the UI kit.
        manualChunks(id) {
          if (!id.includes("node_modules")) return id.includes("packages/api/src/fixtures") ? "fixtures" : undefined;
          // The UI kit and its React Aria base travel together (they import each other).
          if (/@heroui|react-aria|react-stately|@react-aria|@react-stately|@internationalized|tailwind-(variants|merge)/.test(id))
            return "ui-kit";
          if (/@refinedev|@tanstack|lodash|papaparse|pluralize|qs[\\/]/.test(id)) return "refine";
          if (/recharts|d3-|victory-vendor/.test(id)) return "charts";
          return undefined;
        },
      },
    },
  },
});
