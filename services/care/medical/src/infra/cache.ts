import {
  StringKeyspace,
  StructKeyspace,
  expireInHours,
  expireInSeconds,
} from "encore.dev/storage/cache";

import { cluster } from "#lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "#lib/idempotency";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "medical/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * ACA-3500 (f3): the open readings of a medical record, one marker per viewer, child, record,
 * session and basis (ids and fixed words only, never a clinical detail). The value is the
 * opening's start time (epoch milliseconds, f4). The family's "Who viewed" line is written when a
 * reading opens, and again once the opening is `OPENING_CAP_SECONDS` (30 min) old; each read slides
 * the expiry (`OPENING_GAP_SECONDS` in family-line.function.ts, passed on every write; the default
 * below is the same 150 s).
 */
export const readOpenings = new StringKeyspace<{
  tenant: string;
  actor: string;
  athlete: string;
  target: string;
  event: string;
  reason: string;
}>(cluster, {
  keyPattern: "medical/opening/:tenant/:actor/:athlete/:target/:event/:reason",
  defaultExpiry: expireInSeconds(150),
});
