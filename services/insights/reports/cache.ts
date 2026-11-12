import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { JobInputKey, JobInputRecord } from "../../lib/queued-jobs";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "reports/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** A queued export's parameters until its worker claims them (row 20.14; `lib/queued-jobs.ts`). */
export const jobInputs = new StructKeyspace<JobInputKey, JobInputRecord>(cluster, {
  keyPattern: "reports/job-input/:tenant/:job",
  defaultExpiry: expireInHours(24),
});
