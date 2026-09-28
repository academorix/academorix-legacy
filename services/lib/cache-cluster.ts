import { CacheCluster } from "encore.dev/storage/cache";

/** The app's one Redis cluster, shared by every service's keyspaces (declared once, imported). */
export const cluster = new CacheCluster("academorix", { evictionPolicy: "allkeys-lru" });
