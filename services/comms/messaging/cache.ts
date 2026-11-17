// Academorix file contract:
// Purpose: cache, part of this unit.
// Boundary: what cache declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInSeconds,
} from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";
import type { RelayEntry, RelayKey, RelayLogKey } from "../../lib/realtime/relay";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "messaging/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * Message sequence per tenant (fan-out relay). `room` = the tenant id. Long-lived because a
 * tenant stream stays open for hours; a lost key is recovered by `RoomRelay.rewind` on connect.
 */
export const relaySeq = new IntKeyspace<RelayKey>(cluster, {
  keyPattern: "messaging/seq/:room",
  defaultExpiry: expireInHours(24 * 7),
});

/**
 * Link preview text per academy and link (2.70): a page shared twice in a day is fetched once.
 * `found: false` remembers a page with nothing to preview. Holds the page's own public text and
 * the link (which came from a message body), never who shared it; empty strings stand for "none".
 */
export interface UnfurlCacheEntry {
  found: boolean;
  url: string;
  host: string;
  title: string;
  description: string;
  siteName: string;
  image: string;
}

export const unfurlCache = new StructKeyspace<{ tenant: string; hash: string }, UnfurlCacheEntry>(
  cluster,
  {
    keyPattern: "messaging/unfurl/:tenant/:hash",
    defaultExpiry: expireInHours(24),
  },
);

/** Fan-out log: one entry per messaging event, read by every instance tailing the tenant. */
export const relayLog = new StructKeyspace<RelayLogKey, RelayEntry>(cluster, {
  keyPattern: "messaging/log/:room/:seq",
  defaultExpiry: expireInSeconds(60),
});
