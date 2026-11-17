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

/** Board Sequence (fan-out relay). `room` = `<tenant>/<boardId>`. */
export const relaySeq = new IntKeyspace<RelayKey>(cluster, {
  keyPattern: "studio-sync/seq/:room",
  defaultExpiry: expireInHours(1),
});

/** Fan-out log: Yjs updates (base64, ≤ 64 KiB) and awareness frames, 60 s. */
export const relayLog = new StructKeyspace<RelayLogKey, RelayEntry>(cluster, {
  keyPattern: "studio-sync/log/:room/:seq",
  defaultExpiry: expireInSeconds(60),
});
