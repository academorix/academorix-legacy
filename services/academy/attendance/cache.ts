import {
  StringKeyspace,
  StructKeyspace,
  expireInHours,
  expireInSeconds,
} from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "attendance/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Repeat-tap debounce: one check-in per credential per minute (a reader fires several reads). */
export const tapDebounce = new StringKeyspace<{ tenant: string; credential: string }>(cluster, {
  keyPattern: "attendance/tap/:tenant/:credential",
  defaultExpiry: expireInSeconds(60),
});
