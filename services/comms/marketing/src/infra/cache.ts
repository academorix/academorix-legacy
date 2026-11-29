import {
  IntKeyspace,
  StringKeyspace,
  StructKeyspace,
  expireInHours,
  expireInSeconds,
} from "encore.dev/storage/cache";
import type { SiteLiveData } from "@academorix/domain";

import { cluster } from "../../../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../../../lib/idempotency";
import type { JobInputKey, JobInputRecord } from "../../../../lib/queued-jobs";
import type { RateLimitKey } from "../../../../lib/rate-limit";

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

/**
 * ACA-2467: queued jobs' input lives in the database now (`job-inputs.ts`, table `job_inputs`).
 * This old keyspace is read only as a fallback for a job queued by the release before; it is
 * never written and is cleared with the stored input. Remove once no older release runs.
 */
export const legacyJobInputs = new StructKeyspace<JobInputKey, JobInputRecord>(cluster, {
  keyPattern: "marketing/job-input/:tenant/:job",
  defaultExpiry: expireInHours(24),
});

/**
 * The academy website's public live data (`GET /sites/data`, site-v2.ts), per academy and per
 * published version: a publish never reads an answer built for the previous document. A hard
 * 120 s expiry (no stale answer past it); a source change (team archived, trial cancelled) drops
 * the entry at once (site-sources.ts).
 */
export const siteDataCache = new StructKeyspace<{ tenant: string; version: string }, SiteLiveData>(
  cluster,
  { keyPattern: "marketing/site-data/:tenant/:version", defaultExpiry: expireInSeconds(120) },
);
