import { CacheCluster } from "encore.dev/storage/cache";

/** The app's one Redis cluster, shared by every service's keyspaces (declared once, imported). */
export const cluster = new CacheCluster("academorix", { evictionPolicy: "allkeys-lru" });

/**
 * Strict counters (public sign-up / ops limits). `noeviction`: under memory pressure Redis
 * refuses new keys instead of silently dropping a live counter (which reset the count). A refused
 * write errors and `consume` fails open with a warning, so the miss is visible, never silent.
 * Keep it for small, short-TTL counters only; everything else uses `cluster`.
 */
export const strictCluster = new CacheCluster("academorix-strict", {
  evictionPolicy: "noeviction",
});
