import {
  IntKeyspace,
  StructKeyspace,
  expireInHours,
  expireInSeconds,
} from "encore.dev/storage/cache";

import { cluster } from "../../../../lib/cache-cluster";
import type { RelayEntry, RelayKey, RelayLogKey } from "../../../../lib/realtime/relay";

/**
 * Change sequence per tenant (fan-out relay). `room` = the tenant id. Long-lived because a
 * tenant stream stays open for hours; a lost key is recovered by `RoomRelay.rewind` on connect.
 */
export const relaySeq = new IntKeyspace<RelayKey>(cluster, {
  keyPattern: "live/seq/:room",
  defaultExpiry: expireInHours(24 * 7),
});

/** Fan-out log: one entry per change notice, read by every instance tailing the tenant. */
export const relayLog = new StructKeyspace<RelayLogKey, RelayEntry>(cluster, {
  keyPattern: "live/log/:room/:seq",
  defaultExpiry: expireInSeconds(60),
});
