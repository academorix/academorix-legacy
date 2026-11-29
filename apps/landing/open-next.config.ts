// OpenNext adapter config for Cloudflare Workers.
//
// Page cache: the landing is prerendered (251 routes at build), so a visit must be served from
// the cache, not rendered — rendering per request blew the Workers CPU limit (error 1102).
//   incrementalCache  KV (NEXT_INC_CACHE_KV): prerendered + regenerated pages; filled on deploy.
//   tagCache          D1 (NEXT_TAG_CACHE_D1): revalidateTag timestamps, so a Sanity publish
//                     (POST /api/revalidate) marks exactly the affected pages stale.
//   queue             in-worker memory queue (WORKER_SELF_REFERENCE) regenerates a stale page
//                     in the background; enough at landing traffic (no Durable Object needed).
// Bindings per environment are in wrangler.jsonc.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import kvIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/kv-incremental-cache";
import memoryQueue from "@opennextjs/cloudflare/overrides/queue/memory-queue";
import d1NextTagCache from "@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache";

export default defineCloudflareConfig({
  incrementalCache: kvIncrementalCache,
  tagCache: d1NextTagCache,
  queue: memoryQueue,
});
