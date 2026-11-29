import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../../../lib/cache-cluster";

import type { JobInputKey, JobInputRecord } from "../../../../lib/queued-jobs";

/*
 * commerce's only cache use. Money idempotency stays durable in `financial_idempotency`
 * (`op.ts`). ACA-2467: a queued import's input (an opening-balances CSV: athlete ids and amounts,
 * never a payment credential) lives in the database now (`job-inputs.ts`, table `job_inputs`).
 * This old keyspace is read only as a fallback for a job queued by the release before; it is
 * never written and is cleared with the stored input. Remove once no older release runs.
 */
export const legacyJobInputs = new StructKeyspace<JobInputKey, JobInputRecord>(cluster, {
  keyPattern: "commerce/job-input/:tenant/:job",
  defaultExpiry: expireInHours(24),
});
