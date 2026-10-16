/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  // Browser source maps only when CI can upload them to Sentry (scripts/sentry-sourcemaps.mjs
  // uploads, then deletes them): the deployed site never serves a map.
  productionBrowserSourceMaps: Boolean(
    process.env.SENTRY_AUTH_TOKEN?.trim() && process.env.SENTRY_ORG?.trim(),
  ),
  // tests/e2e builds into its own dir so it never collides with a running `next dev`.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // System status lives on Better Stack (STATUS_URL in lib/marketing/site.ts). The old
  // "coming soon" hub redirects there in every locale.
  async redirects() {
    const status = "https://status.academorix.com";
    return [
      // www → apex (the Worker serves both hosts; production only, staging has no www).
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.academorix.com" }],
        destination: "https://academorix.com/:path*",
        permanent: true,
      },
      // Remove explicit /en prefix: /en/... → /... (English is served unprefixed).
      { source: "/en", destination: "/", permanent: true },
      {
        source: "/en/:path((?!.*(?:opengraph|twitter)-image).*)",
        destination: "/:path*",
        permanent: true,
      },
      { source: "/resources/status", destination: status, permanent: true },
      { source: "/ar/resources/status", destination: status, permanent: true },
      { source: "/ru/resources/status", destination: status, permanent: true },
      // 2026-09-29: the family solution page moved from `parents` to `families` (owner
      // terminology decision: "Family" for people-facing places, "Guardian" for the role).
      { source: "/solutions/parents", destination: "/solutions/families", permanent: true },
      { source: "/ar/solutions/parents", destination: "/ar/solutions/families", permanent: true },
      { source: "/ru/solutions/parents", destination: "/ru/solutions/families", permanent: true },
      // The two family-communication articles lost "parent" from their slugs the same day.
      ...[
        [
          "blog",
          "parent-communication-without-the-message-storm",
          "family-communication-without-the-message-storm",
        ],
        ["guides", "parent-communication-playbook", "family-communication-playbook"],
      ].flatMap(([hub, from, to]) =>
        ["", "/ar", "/ru"].map((l) => ({
          source: `${l}/resources/${hub}/${from}`,
          destination: `${l}/resources/${hub}/${to}`,
          permanent: true,
        })),
      ),
    ];
  },
  // Rewrite unprefixed paths to /en/... so English stays unprefixed without middleware.
  async rewrites() {
    return {
      beforeFiles: [
        // "/" has no :path segment (an optional param compiles to "" and OpenNext's matcher throws).
        { source: "/", destination: "/en" },
        // Map unprefixed non-static paths to /en/... (excluding /ar, /ru, /api, /_next, /.well-known, /files).
        {
          source:
            "/:path((?!ar(?:/|$)|ru(?:/|$)|en(?:/|$)|api/|_next/|\\.well-known/|files/)[^.]+)",
          destination: "/en/:path",
        },
      ],
    };
  },
  transpilePackages: [
    "@academorix/api",
    "@academorix/domain",
    "@academorix/brand",
    "@academorix/forms",
    "@academorix/analytics",
    "@academorix/emails",
  ],
  // @academorix/api has its own dev copy of react-query; force one instance so its hooks
  // share this app's QueryClientProvider context.
  turbopack: {
    resolveAlias: {
      "@tanstack/react-query": "./node_modules/@tanstack/react-query",
      // @academorix/forms and /analytics carry dev copies of HeroUI: one instance for the app.
      "@heroui/react": "./node_modules/@heroui/react",
    },
  },
};

export default nextConfig;
