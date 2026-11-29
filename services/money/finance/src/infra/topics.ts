import { Topic } from "encore.dev/pubsub";

import type { JobRequestedV1 } from "../../../../lib/queued-jobs";

/**
 * `finance-job-requested` v1 (row 20.14) — a member asked for an export (the ledger journal, a
 * pay run's bank file); the request returned at once and finance's own worker (`jobs.ts`)
 * builds the file in the background as that member (their AuthData, captured server-side at
 * request time — never request input), then finishes the notifications job with the file. The
 * export's parameters are not in the message: they wait in finance's cache until the worker
 * claims them. Ids only — never a bank value. Internal to finance: no other subscriber.
 *
 * @internal-job — only this service publishes and subscribes; exempt from event versioning.
 */
export const financeJobRequested = new Topic<JobRequestedV1>("finance-job-requested", {
  deliveryGuarantee: "at-least-once",
});
