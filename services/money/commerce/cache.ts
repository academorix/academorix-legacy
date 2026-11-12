import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

import type { JobInputKey, JobInputRecord } from "../../lib/queued-jobs";

/*
 * commerce's only cache use. Money idempotency stays durable in `financial_idempotency`
 * (`op.ts`); this holds a queued import's input until its worker claims it (row 20.14;
 * `lib/queued-jobs.ts`) — an opening-balances CSV (athlete ids and amounts), never a payment
 * credential.
 */
export const jobInputs = new StructKeyspace<JobInputKey, JobInputRecord>(cluster, {
  keyPattern: "commerce/job-input/:tenant/:job",
  defaultExpiry: expireInHours(24),
});
