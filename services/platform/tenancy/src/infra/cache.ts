import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../../../lib/idempotency";
import type { JobInputKey, JobInputRecord } from "../../../../lib/queued-jobs";
import type { RateLimitKey } from "../../../../lib/rate-limit";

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

/*
 * A demo-world run's status and the single-flight lock live in the database
 * (`demo_seed_runs`, tenancy/demo-run-store.ts), not here: this cache is in-memory per
 * instance on Encore Cloud, and the 2026-10-18 staging restart lost a mid-seed run with it.
 */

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

/** Brand import previews (plan 2026-11-11 item 12): per-academy counters (hashed keys). */
export const brandImportCounters = new IntKeyspace<RateLimitKey>(strictCluster, {
  keyPattern: "tenancy/brand-import/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});

/**
 * ACA-2467: queued jobs' input lives in the database now (`job-inputs.ts`, table `job_inputs`).
 * This old keyspace is read only as a fallback for a job queued by the release before; it is
 * never written and is cleared with the stored input. Remove once no older release runs.
 */
export const legacyJobInputs = new StructKeyspace<JobInputKey, JobInputRecord>(cluster, {
  keyPattern: "tenancy/job-input/:tenant/:job",
  defaultExpiry: expireInHours(24),
});
