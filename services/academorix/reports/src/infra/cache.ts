import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster } from "#lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "#lib/idempotency";
import type { JobInputKey, JobInputRecord } from "#lib/queued-jobs";
import type { RateLimitKey } from "#lib/rate-limit";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "reports/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * ACA-2467: queued jobs' input lives in the database now (`job-inputs.ts`, table `job_inputs`).
 * This old keyspace is read only as a fallback for a job queued by the release before; it is
 * never written and is cleared with the stored input. Remove once no older release runs.
 */
export const legacyJobInputs = new StructKeyspace<JobInputKey, JobInputRecord>(cluster, {
  keyPattern: "reports/job-input/:tenant/:job",
  defaultExpiry: expireInHours(24),
});

/**
 * ACA-3966: on-screen runs that return a page of person-naming rows, per member and academy (hashed
 * keys, `#lib/rate-limit`). The rule is a 10-minute sliding window, so a counter outlives two.
 */
export const reportViewPages = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "reports/view-pages/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(25),
});
