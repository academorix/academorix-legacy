import { createMDX } from "fumadocs-mdx/next";
import { join } from "node:path";

import { sourceAliases } from "../../../packages/academorix/cli/src/core/scripts/structure/source-aliases.script.mjs";
import { SECURITY_HEADERS } from "./src/functions/edge.function.mjs";
import { standingExcuses } from "./src/functions/publish-git.mjs";
import { helpRedirects } from "./src/functions/redirects.mjs";
import { rolePaths } from "./src/functions/role-path-facts.mjs";

/**
 * The help centre (help.academorix.com): Fumadocs + MDX, prerendered at build and served by a
 * Cloudflare Worker through OpenNext (wrangler.jsonc, custom-worker.mjs).
 *
 * URLs carry the language, English included: `/en/start/choose-your-role/owner`, `/ar/…`, `/ru/…`,
 * one route tree `app/[lang]/…`, no middleware. This is the shape the in-app Help panel already
 * links to (`<helpCentreUrl>/<lang>/…`, services/platform/support/src/modules/support/actions/help.action.ts).
 * Unlike the landing, English is not served unprefixed through a rewrite: a prerendered page reached through a rewrite
 * hydrates with a different pathname than it was rendered with, and Fumadocs' sidebar, breadcrumb
 * and table of contents all read the pathname. A path without a language redirects to English.
 */
/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  reactStrictMode: true,
  // The docs review gate (src/functions/publish-gate.ts): the excused pages whose excuse still stands, read from
  // git once here (Node only), so a page can show the review-pending banner without git in the Worker.
  env: {
    HELP_EXCUSES_STANDING: standingExcuses(
      join(import.meta.dirname, "src", "content", "docs"),
    ).join(","),
    // The home's role tiles count each role page's own path ("6 pages · about 26 min"), read here
    // from the MDX once (src/functions/role-path-facts.mjs): the Worker has no content files to read.
    HELP_ROLE_PATHS: JSON.stringify(
      rolePaths(join(import.meta.dirname, "src", "content", "docs", "start", "choose-your-role")),
    ),
  },
  // The preview serves `next dev` on 127.0.0.1 and is opened as localhost through a tunnel: let the
  // hot-reload socket through (else the dev badge reports a blocked request).
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  // In-app help ids, the URL move to `/<lang>/<product>/<section>/<page>` and the language default,
  // in that order (src/functions/redirects.mjs; scripts/__tests__/redirects.test.mjs follows every old address).
  async redirects() {
    return helpRedirects();
  },
  // "View as Markdown": `/<lang>/<page>.md` is the page's Markdown (src/app/md/[lang]/[...slug]/route.ts).
  // A path with a dot never matches the language redirect, so this runs after it untouched.
  async rewrites() {
    return [{ source: "/:lang(en|ar|ru)/:path*.md", destination: "/md/:lang/:path*" }];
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
