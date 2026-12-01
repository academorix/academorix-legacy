import { CacheCluster } from "encore.dev/storage/cache";

/** The app's one Redis cluster, shared by every service's keyspaces (declared once, imported). */
export const cluster = new CacheCluster("academorix", { evictionPolicy: "allkeys-lru" });

/**
 * Strict counters (public sign-up / ops limits) and the assistant's write confirmation tokens
 * (ACA-2893). `noeviction`: under memory pressure Redis refuses new keys instead of silently
 * dropping a live one (a counter reset, or a confirmed write turned back into a preview). A
 * refused counter write errors and `consume` fails open with a warning; a refused confirmation
 * makes the write answer a retryable error. Either way the miss is visible, never silent. Keep it
 * for small, short-TTL keys only; everything else uses `cluster`.
 */
export const strictCluster = new CacheCluster("academorix-strict", {
  evictionPolicy: "noeviction",
});
