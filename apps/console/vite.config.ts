import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";

/*
 * The academy console: a static SPA. Deployed later as Cloudflare Workers static assets
 * (wrangler.jsonc, SPA fallback) and wrapped by Tauri v2 for desktop; installable PWA.
 */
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

/** staging / production (the builds that must name their backend). */
function apiStrict(env: Record<string, string>) {
  return ["production", "prod", "staging", "stage"].includes(
    (env.VITE_APP_ENV ?? "").trim().toLowerCase(),
  );
}

/**
 * Source-map upload to Sentry (backlog 1.3). On only when CI provides `SENTRY_AUTH_TOKEN` (an
 * Infisical `/ci` secret, never in a file) and `SENTRY_ORG`; local and preview builds without them
 * skip it and never fail on the upload. The maps are deleted from `dist/` once uploaded, so the
 * deployed site doesn't serve them; stack traces match through debug ids, not the release name.
 */
function sentryUpload(env: Record<string, string>) {
  const authToken = process.env.SENTRY_AUTH_TOKEN?.trim();
  const org = process.env.SENTRY_ORG?.trim();
  if (!authToken || !org) return [];
  // The same name the app reports at runtime (`APP_VERSION` in src/lib/config.ts).
  const appEnv = (env.VITE_APP_ENV ?? "").trim().toLowerCase();
  const envName = ["production", "prod"].includes(appEnv)
    ? "production"
    : ["staging", "stage"].includes(appEnv)
      ? "staging"
      : "development";
  const release = (env.VITE_APP_VERSION ?? "").trim() || `console-${envName}`;
  return [
    sentryVitePlugin({
      authToken,
      org,
      project: "academorix-console", // figentra.yaml cap-observability
      telemetry: false,
      release: { name: release },
      sourcemaps: { filesToDeleteAfterUpload: ["./dist/**/*.map"] },
      // No tracing, replay or debug logging ships (error-reporting.ts turns them off).
      bundleSizeOptimizations: {
        excludeDebugStatements: true,
        excludeTracing: true,
        excludeReplayCanvas: true,
        excludeReplayShadowDom: true,
        excludeReplayIframe: true,
        excludeReplayWorker: true,
      },
    }),
  ];
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  apiPolicy(env);
  const desktop = (env.VITE_TARGET ?? "").trim().toLowerCase() === "desktop";
  // The desktop app signs in through the web console in the system browser: it needs its origin.
  if (desktop && apiStrict(env) && !(env.VITE_CONSOLE_URL ?? "").trim())
    throw new Error(
      "A staging / production desktop build needs VITE_CONSOLE_URL (the web console's origin).",
    );
  return {
    // The Tauri build (docs/adr/0021): a literal, so the web bundle drops every desktop branch.
    define: { __DESKTOP__: JSON.stringify(desktop) },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        // A webview on a custom scheme has no service worker; the desktop app updates through
        // the Tauri updater and always reads live data (no cached API responses either way).
        disable: desktop,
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
          // App shell only — network first, so a deploy is picked up on the next load.
          // API responses are never cached (the console always reads live data).
          navigateFallback: "/index.html",
          globPatterns: ["**/*.{js,css,html,svg,woff2,png,ico}"],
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
      // Last, as Sentry asks: it reads the finished bundles.
      ...sentryUpload(env),
    ],
    resolve: {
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
      rollupOptions: {
        output: {
          // Long-lived vendor chunks, so a console deploy doesn't re-download the UI kit.
          manualChunks(id) {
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
