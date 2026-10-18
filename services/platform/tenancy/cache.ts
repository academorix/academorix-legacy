import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";
import type {
  DemoSeedLockKey,
  DemoSeedLockRecord,
  DemoSeedRunKey,
  DemoSeedRunRecord,
} from "./demo-run-types";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "tenancy/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Public slug checks and academy creation counters (hashed keys), see lib/rate-limit.ts. */
export const signupCounters = new IntKeyspace<RateLimitKey>(strictCluster, {
  keyPattern: "tenancy/signup/:bucket/:key/:window",
  defaultExpiry: expireInHours(25),
});

/** `POST /ops/seed-demo` / `reset-demo` / run status: per-IP attempt counters (hashed keys). */
export const opsSeedCounters = new IntKeyspace<RateLimitKey>(strictCluster, {
  keyPattern: "tenancy/ops-seed/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});

/** A demo-world run's status (tenancy/demo-ops.ts), readable for three days. */
export const demoSeedRuns = new StructKeyspace<DemoSeedRunKey, DemoSeedRunRecord>(cluster, {
  keyPattern: "tenancy/demo-seed/run/:runId",
  defaultExpiry: expireInHours(72),
});

/** The one demo-world run in flight (single-flight lock; expires if a worker dies). */
export const demoSeedLock = new StructKeyspace<DemoSeedLockKey, DemoSeedLockRecord>(cluster, {
  keyPattern: "tenancy/demo-seed/lock/:lock",
  defaultExpiry: expireInHours(1),
});

export interface BrandingCacheKey {
  tenant: string;
}

export interface BrandingCacheEntry {
  /** JSON of AcademyBranding (branding.ts). */
  branding: string;
}

/** Spec 057 §4.2: `brandingFor` answers for 5 min; `tenant-updated` deletes the academy's entry. */
export const brandingCache = new StructKeyspace<BrandingCacheKey, BrandingCacheEntry>(cluster, {
  keyPattern: "tenancy-runtime/branding/:tenant",
  defaultExpiry: expireInMinutes(5),
});
