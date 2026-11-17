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

import type { AuthData } from "../../lib/auth-data";
import { cluster } from "../../lib/cache-cluster";
import {
  idempotencyActor,
  type IdempotencyKey,
  type IdempotencyRecord,
} from "../../lib/idempotency";
import type { RateLimitKey } from "../../lib/rate-limit";
import type { RelayEntry, RelayKey, RelayLogKey } from "../../lib/realtime/relay";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "community/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * The replay scope of one write: per academy, operation AND member (review 2026-11-12, S5). A
 * key another member used never answers with their cached response or skips your write.
 */
export const idemScope = (
  a: { tenantID: string; userID: string } & Partial<Pick<AuthData, "method" | "actingFor">>,
  op: string,
  key: string | undefined,
) => ({ tenant: a.tenantID, actor: idempotencyActor(a), op: `${op}:${a.userID}`, key });

/**
 * Per-member write counters (posts, comments, reactions, reports), see `rate.ts`. The key is a
 * salted hash of tenant + user (lib/rate-limit.ts); no id is stored in the cache.
 */
export const writeCounters = new IntKeyspace<RateLimitKey>(cluster, {
  keyPattern: "community/rate/:bucket/:key/:window",
  defaultExpiry: expireInHours(2),
});

/**
 * Notice sequence per tenant (realtime fan-out relay). `room` = the tenant id. Long-lived because
 * a tenant stream stays open for hours; a lost key is recovered by `RoomRelay.rewind` on connect.
 */
export const relaySeq = new IntKeyspace<RelayKey>(cluster, {
  keyPattern: "community/seq/:room",
  defaultExpiry: expireInHours(24 * 7),
});

/** Fan-out log: one entry per community notice, read by every instance tailing the tenant. */
export const relayLog = new StructKeyspace<RelayLogKey, RelayEntry>(cluster, {
  keyPattern: "community/log/:room/:seq",
  defaultExpiry: expireInSeconds(60),
});
