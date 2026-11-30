// OpenNext adapter config for Cloudflare Workers (ADR-0021 §1), same shape as apps/academorix/landing.
//
// Page cache: a visit must not call the API. Every page reads `GET /sites/resolve` through
// Next's data cache (src/functions/site.function.ts `unstable_cache`: keyed by host, 60 s, tagged `site:<host>`);
// these overrides keep that cache in Cloudflare instead of per-isolate memory.
//   incrementalCache  KV (NEXT_INC_CACHE_KV): the cached `sites/resolve` answers.
//   tagCache          D1 (NEXT_TAG_CACHE_D1): revalidateTag timestamps, so a publish
//                     (POST /api/revalidate from marketing) makes exactly that academy's hosts stale.
//   queue             in-worker memory queue (WORKER_SELF_REFERENCE) refreshes a stale entry
//                     in the background.
// Bindings per environment are in wrangler.jsonc.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import kvIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/kv-incremental-cache";
import memoryQueue from "@opennextjs/cloudflare/overrides/queue/memory-queue";
import d1NextTagCache from "@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache";

// OFF by default (launch batch F): the KV namespace and D1 database are not set up in the
// Cloudflare account yet. Build with SITES_PAGE_CACHE=kv (and uncomment the bindings in
// wrangler.jsonc) to turn the page cache on; without it every visit renders and reads
// `sites/resolve` through Next's own fetch revalidate, as before.
const pageCacheOn = process.env.SITES_PAGE_CACHE === "kv";

export default defineCloudflareConfig(
  pageCacheOn
    ? { incrementalCache: kvIncrementalCache, tagCache: d1NextTagCache, queue: memoryQueue }
    : {},
);
