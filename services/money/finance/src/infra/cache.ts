import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../../../lib/cache-cluster";

import type { JobInputKey, JobInputRecord } from "../../../../lib/queued-jobs";

/*
 * finance's only cache use. Write idempotency stays durable in the database (`op.ts`).
 * ACA-2467: a queued export's parameters (a period, or a pay run id + format — never a bank value)
 * live in the database now (`job-inputs.ts`, table `job_inputs`). This old keyspace is read only
 * as a fallback for a job queued by the release before; it is never written and is cleared with
 * the stored input. Remove once no older release runs.
 */
export const legacyJobInputs = new StructKeyspace<JobInputKey, JobInputRecord>(cluster, {
  keyPattern: "finance/job-input/:tenant/:job",
  defaultExpiry: expireInHours(24),
});
