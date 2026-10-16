import { CacheCluster } from "encore.dev/storage/cache";

/** The app's one Redis cluster, shared by every service's keyspaces (declared once, imported). */
export const cluster = new CacheCluster("academorix", { evictionPolicy: "allkeys-lru" });

/**
 * Strict counters: every fixed-window rate limit (`lib/rate-limit.ts`: public sign-up, auth,
 * public links, ops seeding) and the person-lookup cap. `noeviction`: under memory pressure Redis
 * refuses new keys instead of silently dropping a live counter (which reset the count). The
 * refused write errors, `consume` / `spent` log a warning and let the request through, so a miss
 * is visible, never silent. Only tiny counters with a TTL of at most a day belong here (they
 * expire on their own, so the cluster cannot fill up); caches, idempotency records and anything
 * larger stay on `cluster`. Placement is pinned by `cache-cluster.test.ts`; see ADR 0018.
 */
export const strictCluster = new CacheCluster("academorix-strict", {
  evictionPolicy: "noeviction",
});
