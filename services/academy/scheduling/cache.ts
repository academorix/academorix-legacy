import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "scheduling/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** The feed fetches per feed and misses per address (hashed keys), feeds.ts. */
export const feedCounters = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "scheduling/feed/:bucket/:key/:window",
  defaultExpiry: expireInMinutes(5),
});

/**
 * A feed fetched on its OLD path-form URL (`/feeds/:feedId/:token`, trace leak f2): 1 for 30 days
 * after the last such fetch. The feed list answers `oldLink: true` for it, so the app asks the family
 * to "Update your calendar link" before the old form stops (2027-01-31). Keyed by the feed's public
 * id only (never the token).
 */
export const feedOldLinkFetches = new IntKeyspace<{ feedId: string }>(cluster, {
  keyPattern: "scheduling/feed-old-link/:feedId",
  defaultExpiry: expireInHours(24 * 30),
});
