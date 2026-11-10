import {
  IntKeyspace,
  StringKeyspace,
  StructKeyspace,
  expireInHours,
} from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { JobInputKey, JobInputRecord } from "../../lib/queued-jobs";
import type { RateLimitKey } from "../../lib/rate-limit";

/** Replay store for this service's writes (24 h per tenant). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "marketing/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Per-tenant send limits (campaign sends, test sends, public unsubscribe), lib/rate-limit.ts. */
export const sendLimits = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "marketing/limit/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});

/** Server-side ad conversions sent per provider × event id (ad-conversions.ts): no double count. */
export const adConversionClaims = new StringKeyspace<{ provider: string; eventId: string }>(
  cluster,
  { keyPattern: "marketing/adconv/:provider/:eventId", defaultExpiry: expireInHours(24 * 7) },
);

/** A queued export's parameters until its worker claims them (row 20.14; `lib/queued-jobs.ts`). */
export const jobInputs = new StructKeyspace<JobInputKey, JobInputRecord>(cluster, {
  keyPattern: "marketing/job-input/:tenant/:job",
  defaultExpiry: expireInHours(24),
});
