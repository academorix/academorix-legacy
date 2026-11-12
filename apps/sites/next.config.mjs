import { sourceAliases } from "../../tools/scripts/source-aliases.mjs";

/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  // Each academy picks its own default language, unknown at build time: unprefixed paths go to
  // the `_` segment ("the site's default language"); /en, /ar, /ru pick a language explicitly.
  async rewrites() {
    return {
      beforeFiles: [
        // "/" has no :path segment (an optional param compiles to "" and OpenNext's matcher throws).
        { source: "/", destination: "/_" },
        {
          // `api/revalidate` is the publish purge route (app/api/revalidate), not an academy page.
          source: "/:path((?!ar(?:/|$)|ru(?:/|$)|en(?:/|$)|_(?:/|$)|_next/|api/revalidate$)[^.]+)",
          destination: "/_/:path",
        },
      ],
    };
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
  transpilePackages: ["@academorix/api", "@academorix/domain"],
  // Structure Wave D: Turbopack has no option for a custom export condition, so the
  // `academorix-source` targets of the workspace packages are written out as aliases. `next dev` and
  // `next build` read package source, as before, and need no dist/.
  turbopack: { resolveAlias: sourceAliases(import.meta.dirname) },
};

export default nextConfig;
