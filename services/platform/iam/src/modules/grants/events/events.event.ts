import { Topic } from "encore.dev/pubsub";

import type { JobRequestedV1 } from "#lib/queued-jobs";

/*
 * `iam.grant-changed` v1 — a grant was given or revoked. Role holders other services list
 * follow it: safety keeps the DSL rota (holders of `dsl`) from it, the rota's only source (the
 * interim `safety.syncDslRota` feed was removed, ACA-3090). Ids + the role only; names come from
 * the subscriber's directory.
 * Published only through iam's outbox (grant-outbox.ts, ACA-2929): staged in the grant's own
 * transaction, so a committed grant always reaches its four subscribers
 * (grant-changed-subscribers.ts). The message is built by `grantChangedMessage` (grant-message.ts).
 */
export interface GrantChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  kind: "given" | "revoked";
  grantId: string;
  userId: string;
  role: string | null;
  permission: string | null;
  scopePath: string;
  occurredAt: string;
}

export const grantChanged = new Topic<GrantChangedV1>("grant-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `iam-job-requested` v1 (row 20.14) — a member queued a large staff-invite import; the request
 * returned at once and iam's own worker (`staff-import.ts`) runs it in the background as that
 * member (their AuthData, captured server-side at request time — never request input),
 * reporting progress on the notifications job. The CSV is not in the message: it waits in iam's
 * cache until the worker claims it. Internal to iam: no other subscriber.
 *
 * @internal-job — only this service publishes and subscribes; exempt from event versioning.
 */
export const iamJobRequested = new Topic<JobRequestedV1>("iam-job-requested", {
  deliveryGuarantee: "at-least-once",
});
