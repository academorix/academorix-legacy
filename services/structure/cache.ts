import { cacheCluster } from "../lib/cache-cluster";

/**
 * Idempotency keyspace for structure writes (24h deduplication per tenant).
 */
export const store = cacheCluster.registerKeyspace("structure-idempotency", {
  key: ["tenantId", "op", "key"],
  value: "json",
  ttlSeconds: 86400, // 24 hours
});
