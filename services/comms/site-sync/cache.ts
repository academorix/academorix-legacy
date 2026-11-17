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
import type { RelayEntry, RelayKey, RelayLogKey } from "../../lib/realtime/relay";

/**
 * Room Sequence (fan-out relay). `room` = the academy's tenant id (one shared draft each). A day:
 * an idle draft's counter outlives a quiet weekend afternoon; the hub rewinds if it still lapses.
 */
export const relaySeq = new IntKeyspace<RelayKey>(cluster, {
  keyPattern: "site-sync/seq/:room",
  defaultExpiry: expireInHours(24),
});

/** Fan-out log: Yjs updates (base64, ≤ 64 KiB), awareness and snapshot results, 60 s. */
export const relayLog = new StructKeyspace<RelayLogKey, RelayEntry>(cluster, {
  keyPattern: "site-sync/log/:room/:seq",
  defaultExpiry: expireInSeconds(60),
});

/**
 * "A live session holds this academy's draft somewhere": refreshed by every instance with an open
 * copy (at most every 20 s, on its members' frames), lapses 90 s after the last. A copy opened
 * while it is absent may ask marketing to compact the stored state (plan §18.6).
 */
export const liveMarks = new IntKeyspace<{ tenant: string }>(cluster, {
  keyPattern: "site-sync/live/:tenant",
  defaultExpiry: expireInSeconds(90),
});
