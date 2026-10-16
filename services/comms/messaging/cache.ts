import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInSeconds,
} from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";
import type { RelayEntry, RelayKey, RelayLogKey } from "../../lib/realtime/relay";

import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "messaging/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/** Per-recipient fan-out relay (room = `<tenant>:<user>`), same pattern as `platform/live`. */
export const relaySeq = new IntKeyspace<RelayKey>(cluster, {
  keyPattern: "messaging/seq/:room",
  defaultExpiry: expireInHours(24 * 7),
});
export const relayLog = new StructKeyspace<RelayLogKey, RelayEntry>(cluster, {
  keyPattern: "messaging/log/:room/:seq",
  defaultExpiry: expireInSeconds(60),
});
