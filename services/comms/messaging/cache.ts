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

/** Fan-out log: one entry per messaging event, read by every instance tailing the tenant. */
export const relayLog = new StructKeyspace<RelayLogKey, RelayEntry>(cluster, {
  keyPattern: "messaging/log/:room/:seq",
  defaultExpiry: expireInSeconds(60),
});
