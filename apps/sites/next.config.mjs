import { SECURITY_HEADERS } from "./security-headers.mjs";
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
  // Pages and route handlers; the Worker entry sets the same on every answer and adds
  // X-Robots-Tag outside production, public/_headers covers static assets.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value })),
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
