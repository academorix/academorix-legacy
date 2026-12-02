import { sourceAliases } from "../../../packages/academorix/cli/src/core/scripts/structure/source-aliases.script.mjs";
import {
  storeOpen,
  storeOrigin,
  storeRedirects,
  storeRewrites,
} from "./src/functions/apps-store/hosts.function.mjs";

/**
 * The language prefixes (`src/functions/i18n/locale.function.ts` LOCALES minus English; scripts/__tests__/locale-table.test.mjs
 * keeps this list in step). "" is English, served unprefixed.
 */
const PREFIXES = [
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-hans",
  "fr",
  "es",
  "pt-br",
  "de",
  "tr",
];
/** Languages rendered on demand: their Open Graph cards are the English ones (redirects below). */
const ON_DEMAND = PREFIXES.filter((p) => p !== "ar" && p !== "ru");
/** English plus every prefix: `["", "/ar", "/hi", …]`. */
const LOCALE_ROOTS = ["", ...PREFIXES.map((p) => `/${p}`)];

/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  // Local review through a tunnel: let the dev server answer the tunnel's host (dev only).
  allowedDevOrigins: ["*.ngrok-free.app", "*.trycloudflare.com"],
  // apps/e2e builds into its own dir so it never collides with a running `next dev`.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // System status lives on Better Stack (STATUS_URL in src/functions/marketing/site.function.ts). The old
  // "coming soon" hub redirects there in every locale.
  async redirects() {
    const status = "https://status.academorix.com";
    const consoleOrigin =
      process.env.NEXT_PUBLIC_CONSOLE_URL?.replace(/\/$/, "") ||
      (process.env.NODE_ENV === "development" ? "http://localhost:3200" : undefined);
    return [
      // ACA-2603: `/store` on the landing's host → the Apps store host, once the build has a store
      // origin (staging, production) and the store is open there (src/functions/apps-store/hosts.function.mjs).
      ...storeRedirects(
        PREFIXES,
        storeOrigin(process.env.NEXT_PUBLIC_APPS_STORE_URL),
        storeOpen(process.env.NEXT_PUBLIC_APP_ENV),
      ),
      // www → apex (the Worker serves both hosts), production and staging (academorix.online).
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.academorix.com" }],
        destination: "https://academorix.com/:path*",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.academorix.online" }],
        destination: "https://academorix.online/:path*",
        permanent: true,
      },
      // Remove explicit /en prefix: /en/... → /... (English is served unprefixed).
      { source: "/en", destination: "/", permanent: true },
      {
        source: "/en/:path((?!.*(?:opengraph|twitter)-image).*)",
        destination: "/:path*",
        permanent: true,
      },
      // The on-demand languages (every one but Arabic and Russian) share the English Open Graph card:
      // their image routes redirect to the English file (the version in the query, `?<hash>`, is
      // kept), so no card is drawn per language and per page. The app has no `twitter-image` route
      // (the Twitter card uses the Open Graph image, see `src/functions/marketing/share-meta.function.ts`), so a
      // `twitter-image` address lands on the same `opengraph-image`.
      ...["opengraph-image", "twitter-image"].map((img) => ({
        source: `/:locale(${ON_DEMAND.join("|")})/:path*/${img}`,
        destination: "/:path*/opengraph-image",
        permanent: false,
      })),
      ...["opengraph-image", "twitter-image"].map((img) => ({
        source: `/:locale(${ON_DEMAND.join("|")})/${img}`,
        destination: "/opengraph-image",
        permanent: false,
      })),
      ...LOCALE_ROOTS.map((l) => ({
        source: `${l}/resources/status`,
        destination: status,
        permanent: true,
      })),
      // 2026-09-29: the family solution page moved from `parents` to `families` (owner
      // terminology decision: "Family" for people-facing places, "Guardian" for the role).
      ...LOCALE_ROOTS.map((l) => ({
        source: `${l}/solutions/parents`,
        destination: `${l}/solutions/families`,
        permanent: true,
      })),
      // 2026-11-15 (CONTENT-MAP.md): the Enterprise page replaces the academy-groups solution page.
      ...LOCALE_ROOTS.map((l) => ({
        source: `${l}/solutions/academy-groups`,
        destination: `${l}/enterprise`,
        permanent: true,
      })),
      // 2026-11-15 (CONTENT-MAP.md): the capability pages replace the long features page and the
      // earlier product tours; Oversight is its own product page.
      ...[
        ["/features", "/product"],
        ["/product/money", "/product/payments"],
        ["/product/families", "/product/messaging"],
        ["/product/safety", "/safety"],
        ["/product/ai", "/ai"],
        ["/solutions/sports-authorities", "/oversight"],
        // 2026-11-16 (owner, D2): the Operations add-on is Workforce (tasks, checklists, duty rota).
        ["/pricing/add-ons/operations", "/pricing/add-ons/workforce"],
        // 2026-11-17 (owner, 15 and 16 Nov): Intercom is out of the stack, so its integration page is gone.
        ["/integrations/intercom", "/integrations"],
      ].flatMap(([from, to]) =>
        LOCALE_ROOTS.map((l) => ({
          source: `${l}${from}`,
          destination: `${l}${to}`,
          permanent: true,
        })),
      ),
      // 2026-11-15 (owner): /start is not a page, it is the "Start 15-day free trial" entry (the
      // address ads and emails use). It goes to the console's self-serve sign-up and keeps the
      // query (plan, source, utm_*: Next passes the source query on to the destination). Same
      // rule as `resolveHref` in src/functions/marketing/site.function.ts: the console's address is the build's
      // NEXT_PUBLIC_CONSOLE_URL (the dev console under `next dev`), and a build without it sends
      // the visitor to the demo request instead. Temporary: the target depends on the build.
      ...LOCALE_ROOTS.map((l) => ({
        source: `${l}/start`,
        destination: consoleOrigin ? `${consoleOrigin}/sign-up` : `${l}/demo`,
        permanent: false,
      })),
      // /platform was never a page: the platform is /product.
      ...LOCALE_ROOTS.map((l) => ({
        source: `${l}/platform`,
        destination: `${l}/product`,
        permanent: true,
      })),
      // 2026-11-15 (PAGE-TYPES section 12): "Any other sport" is a section of /sports, not a page.
      ...LOCALE_ROOTS.map((l) => ({
        source: `${l}/sports/other`,
        destination: `${l}/sports#your-sport`,
        permanent: true,
      })),
      // The two family-communication articles lost "parent" from their slugs the same day.
      ...[
        [
          "blog",
          "parent-communication-without-the-message-storm",
          "family-communication-without-the-message-storm",
        ],
        ["guides", "parent-communication-playbook", "family-communication-playbook"],
      ].flatMap(([hub, from, to]) =>
        LOCALE_ROOTS.map((l) => ({
          source: `${l}/resources/${hub}/${from}`,
          destination: `${l}/resources/${hub}/${to}`,
          permanent: true,
        })),
      ),
      // 2026-11-15 (owner, PAGE-TYPES section 6, "no thin pages"): case studies and webinars are
      // withdrawn until real content exists (their documents stay in the content model), and the
      // landing's own help index is replaced by the Help Centre (apps/academorix/docs, HELP_CENTRE_URL in
      // src/constants/marketing/content/collections.constant.ts), in the visitor's language. `:path*` also matches
      // the hub itself.
      ...LOCALE_ROOTS.flatMap((l) => [
        ...["case-studies", "webinars"].map((hub) => ({
          source: `${l}/resources/${hub}/:path*`,
          destination: `${l}/resources`,
          permanent: true,
        })),
        {
          source: `${l}/resources/help/:path*`,
          // The Help Centre is in English, Arabic and Russian; the other languages open its English.
          destination: `https://help.academorix.com/${l === "/ar" || l === "/ru" ? l.slice(1) : "en"}`,
          permanent: true,
        },
      ]),
    ];
  },
  // The public certificate check (`/check`, `/check/<number>`, `/c/<token>`) and the token pages: a number or a QR token
  // is a credential, and an answer is about one certificate, so these addresses are never cached,
  // never indexed and never send a Referer (the page also says so in its metadata).
  // Every other address that carries a credential (the pay link, the join link, the share link, the
  // document signing id, the account deletion link, and the magic link whose token is in the query)
  // also sends no Referer: a click
  // from such a page to another site must not leak the full address. Response headers, in every
  // language prefix; the Worker applies `headers()` (OpenNext), there is no `public/_headers` file.
  // scripts/__tests__/referrer-policy.test.mjs keeps this list and the locale list in step.
  async headers() {
    const private_ = [
      { key: "Cache-Control", value: "private, no-store, max-age=0" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "Referrer-Policy", value: "no-referrer" },
    ];
    // The token pages (a family invite, a sign link, a sign-in link, an account deletion link): never
    // cached, never indexed. A
    // share page (`/s/:token`) is a public snapshot cached a minute by the page itself: noindex and no
    // Referer only. An older pay link (`/pay/<token>`) is never cached either since ACA-2952 v2.
    const tokenHeaders = private_.filter((h) => h.key !== "Cache-Control");
    return LOCALE_ROOTS.flatMap((l) => [
      ...[
        "/check",
        "/check/:number",
        "/c/:token",
        "/join/:token",
        // ACA-2952: the family invite's fragment form.
        "/join",
        "/documents/sign/:id",
        "/delete-account/:token",
        // ACA-2952: the fragment form's page (the token never reaches the server, the page still asks
        // for no Referer and no caching).
        "/delete-account",
        "/auth/magic",
        // ACA-2952 u5: the pay link's fragment form (drawn in the browser, nothing to cache), and the
        // live score's fragment form and its older path link (one redirect).
        "/pay",
        "/live",
        "/live/:token",
        // ACA-2952 v2: an older pay link is only ONE redirect to `/pay#token=…` now (`/pay/inv_…` is
        // the app's open-in-app page): never cached, like the live score's older path.
        "/pay/:token",
      ].map((path) => ({ source: `${l}${path}`, headers: private_ })),
      { source: `${l}/s/:token`, headers: tokenHeaders },
    ]);
  },
  // Rewrite unprefixed paths to /en/... so English stays unprefixed without middleware.
  async rewrites() {
    return {
      beforeFiles: [
        // ACA-2603: on the Apps store host every address is the store's route group
        // (`/<locale>/store/...`); first, so the English rewrite below never sees them.
        ...storeRewrites(PREFIXES),
        // "/" has no :path segment (an optional param compiles to "" and OpenNext's matcher throws).
        { source: "/", destination: "/en" },
        // Map unprefixed non-static paths to /en/... (excluding every language prefix, /api, /_next,
        // /.well-known, /files).
        {
          source: `/:path((?!${[...PREFIXES, "en"].map((p) => `${p}(?:/|$)`).join("|")}|api/|_next/|\\.well-known/|files/)[^.]+)`,
          destination: "/en/:path",
        },
      ],
    };
  },
  // AVIF first, WebP fallback; widths follow the Tailwind breakpoints (sm 640, md 768, lg 1024, xl 1280).
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [360, 640, 768, 1024, 1280, 1920],
    imageSizes: [96, 200, 320, 560],
  },
  transpilePackages: [
    "@academorix/api",
    "@academorix/domain",
    "@academorix/brand",
    "@academorix/chunk-reload",
    "@academorix/console-notice",
    "@academorix/forms",
    "@academorix/i18n",
    "@academorix/analytics",
    "@academorix/emails",
    "@academorix/ui",
  ],
  // @academorix/api has its own dev copy of react-query; force one instance so its hooks
  // share this app's QueryClientProvider context.
  turbopack: {
    resolveAlias: {
      // Structure Wave D: Turbopack has no option for a custom export condition, so the
      // `academorix-source` targets of the workspace packages are written out as aliases. `next dev`
      // and `next build` read package source, as before, and need no dist/.
      ...sourceAliases(import.meta.dirname),
      "@tanstack/react-query": "./node_modules/@tanstack/react-query",
      // @academorix/forms and /analytics carry dev copies of HeroUI: one instance for the app.
      "@heroui/react": "./node_modules/@heroui/react",
    },
  },
};

// Live review preview on box 1 (preview branch only, never pushed).
nextConfig.allowedDevOrigins = [
  ...(nextConfig.allowedDevOrigins ?? []),
  "preview.academorix.online",
];
export default nextConfig;
