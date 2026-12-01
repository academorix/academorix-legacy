import { LOCALE_ALT } from "./src/constants/locale-codes.constant.mjs";
import {
  SECURITY_HEADERS,
  contentSecurityPolicy,
} from "./src/functions/security-headers.function.mjs";
import { sourceAliases } from "../../../packages/academorix/cli/src/core/scripts/structure/source-aliases.script.mjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  // A second local server beside the shared one (own build folder): NEXT_DIST_DIR=.next-e2e.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // Each academy picks its own default language, unknown at build time: unprefixed paths go to
  // the `_` segment ("the site's default language"); /en, /ar, /ru pick a language explicitly.
  async rewrites() {
    return {
      beforeFiles: [
        // "/" has no :path segment (an optional param compiles to "" and OpenNext's matcher throws).
        { source: "/", destination: "/_" },
        {
          // `api/revalidate` is the publish purge route (app/api/revalidate), `embed/v1/words` the
          // widgets loader's words (app/embed/v1/words): neither is an academy page.
          source: `/:path((?!(?:${LOCALE_ALT})(?:/|$)|_(?:/|$)|_next/|api/revalidate$|embed/v1/words$)[^.]+)`,
          destination: "/_/:path",
        },
        // The Website editor's preview (plan sites-builder §10): `/~preview/<token>/<path>`, with
        // or without a language prefix, goes to its own route (app/site-preview), never to a
        // published page. Last, and matched on what the rules above made of the address: Next and
        // OpenNext apply EVERY matching beforeFiles rule in turn, so a preview rule placed first
        // would be rewritten again by the catch-all (`/site-preview/…` → `/_/site-preview/…`).
        // Unprefixed, the catch-all has already turned `/~preview/…` into `/_/~preview/…`. Each in
        // two forms, since an optional :path compiles to "" (see "/" above).
        { source: "/_/~preview/:token", destination: "/site-preview/_/:token" },
        { source: "/_/~preview/:token/:path([^.]+)", destination: "/site-preview/_/:token/:path" },
        {
          source: `/:locale(${LOCALE_ALT})/~preview/:token`,
          destination: "/site-preview/:locale/:token",
        },
        {
          source: `/:locale(${LOCALE_ALT})/~preview/:token/:path([^.]+)`,
          destination: "/site-preview/:locale/:token/:path",
        },
        // The embeddable widgets (study 03-embed-widgets): `/~embed/<widget>`, with or without a
        // language prefix, goes to its own route (app/embed), never to a published page. After
        // the preview rules for the same reason (every matching rule applies in turn); unprefixed,
        // the catch-all has already turned `/~embed/…` into `/_/~embed/…`. The query (look,
        // theme, id) rides along. Off (a 404) unless SITES_WIDGETS=on (src/functions/embed.function.ts).
        { source: "/_/~embed/:widget", destination: "/embed/_/:widget" },
        { source: `/:locale(${LOCALE_ALT})/~embed/:widget`, destination: "/embed/:locale/:widget" },
        // Website pictures (content contract §2): `/~img/<key>?w=` goes to its own route
        // (app/site-image), which asks the API and streams the picture same-origin. Last, for the
        // same reason as the rules above: the catch-all has already turned `/~img/…` into
        // `/_/~img/…`. Pages link it without a language prefix only; the width rides along.
        { source: "/_/~img/:key", destination: "/site-image/:key" },
        // A download section's PDF (wave 3f): `/~dl/<key>` goes to its own route (app/site-download),
        // which asks the API and streams the file same-origin, like a picture.
        { source: "/_/~dl/:key", destination: "/site-download/:key" },
      ],
    };
  },
  // Pages and route handlers; the Worker entry sets the same on every answer and adds
  // X-Robots-Tag outside production, public/_headers covers static assets.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value })),
      },
      // The form paths also allow the security check (security-headers.mjs `isFormPath`); a later
      // entry wins for the same header.
      ...[
        "/:step(trial|register)",
        "/:step(trial|register)/:sub(when|details|confirm|done)",
        `/:locale(${LOCALE_ALT})/:step(trial|register)`,
        `/:locale(${LOCALE_ALT})/:step(trial|register)/:sub(when|details|confirm|done)`,
        "/contact",
        `/:locale(${LOCALE_ALT})/contact`,
        "/~embed/:widget(trial|register|enquiry)",
        `/:locale(${LOCALE_ALT})/~embed/:widget(trial|register|enquiry)`,
      ].map((source) => ({
        source,
        headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy("/trial") }],
      })),
    ];
  },
  // Soft navigation (SiteNavLink, src/components/site/nav-link.tsx): the client keeps a page it was
  // given by a full prefetch (the main menu's links) for a minute, as long as the site's own copy
  // of `sites/resolve` is reused (src/functions/site.function.ts), so a publish shows within the minute it did before;
  // a page that was only asked for on a click is never kept (dynamic: 0), and Back and Forward
  // restore what the browser remembers whatever these say.
  experimental: { staleTimes: { dynamic: 0, static: 60 } },
  transpilePackages: [
    "@academorix/api",
    "@academorix/brand",
    "@academorix/chunk-reload",
    "@academorix/console-notice",
    "@academorix/domain",
    "@academorix/ui",
  ],
  // Structure Wave D: Turbopack has no option for a custom export condition, so the
  // `academorix-source` targets of the workspace packages are written out as aliases. `next dev` and
  // `next build` read package source, as before, and need no dist/.
  turbopack: { resolveAlias: sourceAliases(import.meta.dirname) },
};

export default nextConfig;
