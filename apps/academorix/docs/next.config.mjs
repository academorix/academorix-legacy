import { createMDX } from "fumadocs-mdx/next";

import { sourceAliases } from "../../../packages/academorix/cli/src/core/scripts/structure/source-aliases.script.mjs";
import { articleRedirects } from "./src/functions/article-ids.function.mjs";
import { SECURITY_HEADERS } from "./src/functions/edge.function.mjs";

/**
 * The help centre (help.academorix.com): Fumadocs + MDX, prerendered at build and served by a
 * Cloudflare Worker through OpenNext (wrangler.jsonc, custom-worker.mjs).
 *
 * URLs carry the language, English included: `/en/getting-started/owners`, `/ar/…`, `/ru/…`, one
 * route tree `app/[lang]/…`, no middleware. This is the shape the in-app Help panel already links
 * to (`<helpCentreUrl>/<lang>/…`, services/platform/support/src/modules/support/actions/help.action.ts). Unlike the landing, English
 * is not served unprefixed through a rewrite: a prerendered page reached through a rewrite
 * hydrates with a different pathname than it was rendered with, and Fumadocs' sidebar, breadcrumb
 * and table of contents all read the pathname. A path without a language redirects to English.
 */
/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  reactStrictMode: true,
  // The preview serves `next dev` on 127.0.0.1 and is opened as localhost through a tunnel: let the
  // hot-reload socket through (else the dev badge reports a blocked request).
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  async redirects() {
    return [
      // In-app help links (`<helpCentreUrl>/<lang>/articles/<id>`, src/functions/article-ids.function.mjs).
      ...articleRedirects(),
      // The home and any path without a language: English. Temporary, so a later language
      // negotiation can change it without browsers having cached the answer.
      { source: "/", destination: "/en", permanent: false },
      {
        source:
          "/:path((?!ar(?:/|$)|ru(?:/|$)|en(?:/|$)|api/|_next/|\\.well-known/|brand/|og/)[^.]+)",
        destination: "/en/:path",
        permanent: true,
      },
    ];
  },
  // The same headers are set again by the Worker entry on every answer. Not under `next dev`:
  // its hot reload needs eval and a websocket the policy refuses.
  async headers() {
    if (process.env.NODE_ENV !== "production") return [];
    return [
      {
        source: "/:path*",
        headers: Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value })),
      },
    ];
  },
  transpilePackages: [
    "@academorix/brand",
    "@academorix/chunk-reload",
    "@academorix/console-notice",
  ],
  // The internal documents (src/internal) never ship: no server bundle traces them.
  outputFileTracingExcludes: { "*": ["./src/internal/**"] },
  turbopack: {
    resolveAlias: {
      // Workspace packages are read from source (packages/academorix/cli/src/core/scripts/structure/source-aliases.script.mjs), as in apps/academorix/landing.
      ...sourceAliases(import.meta.dirname),
    },
  },
};

const withMDX = createMDX();

export default withMDX(nextConfig);
