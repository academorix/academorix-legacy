import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

import type { JobInputKey, JobInputRecord } from "../../lib/queued-jobs";

/*
 * finance's only cache use. Write idempotency stays durable in the database (`op.ts`); this
 * holds a queued export's parameters (a period, or a pay run id + format — never a bank value)
 * until its worker claims them (row 20.14; `lib/queued-jobs.ts`).
 */
export const jobInputs = new StructKeyspace<JobInputKey, JobInputRecord>(cluster, {
  keyPattern: "finance/job-input/:tenant/:job",
  defaultExpiry: expireInHours(24),
});
