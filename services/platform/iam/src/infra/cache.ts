import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster } from "../../../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../../../lib/idempotency";
import type { JobInputKey, JobInputRecord } from "../../../../lib/queued-jobs";
import type { RateLimitKey } from "../../../../lib/rate-limit";

export interface GrantsCacheKey {
  tenant: string;
  user: string;
}

export interface GrantsCacheEntry {
  version: number;
  /** JSON of GrantData[] (lib/auth-data.ts). */
  grants: string;
}

/** Grants per (user, tenant). An entry is used only while its version equals grant_versions. */
export const grantsCache = new StructKeyspace<GrantsCacheKey, GrantsCacheEntry>(cluster, {
  keyPattern: "iam/grants/:tenant/:user",
  defaultExpiry: expireInMinutes(10),
});

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "iam/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * ACA-2467: queued jobs' input lives in the database now (`job-inputs.ts`, table `job_inputs`).
 * This old keyspace is read only as a fallback for a job queued by the release before; it is
 * never written and is cleared with the stored input. Remove once no older release runs.
 */
export const legacyJobInputs = new StructKeyspace<JobInputKey, JobInputRecord>(cluster, {
  keyPattern: "iam/job-input/:tenant/:job",
  defaultExpiry: expireInHours(24),
});

/**
 * ACA-2144: attempts to open an invite link (per address, per code) and pending-invite reads,
 * as salted hashes only (`lib/rate-limit.ts`). The longest window is an hour.
 */
export const inviteOpenHits = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "iam/invite-open/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(70),
});
