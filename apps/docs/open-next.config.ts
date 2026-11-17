// Academorix file contract:
// Purpose: OpenNext adapter config for Cloudflare Workers.
// Boundary: what open-next.config declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

// OpenNext adapter config for Cloudflare Workers.
//
// Every help page is prerendered at build (generateStaticParams, dynamicParams = false) and the
// help centre never revalidates: new content ships with a deploy. So the page cache is the
// Worker's own static assets (read-only, filled by the build), with no KV namespace, D1 database
// or queue to create, and cache interception answers a prerendered page without starting Next.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
