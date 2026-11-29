import {
  StringKeyspace,
  StructKeyspace,
  expireInHours,
  expireInMinutes,
} from "encore.dev/storage/cache";

import { cluster, strictCluster } from "../../../../lib/cache-cluster";

import type { IdempotencyKey, IdempotencyRecord } from "../../../../lib/idempotency";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "video-analysis/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * Nonces of signed worker calls (ADR 0045), kept past the 5-minute clock window so a call can't be
 * replayed. On the `noeviction` cluster: an evicted nonce would reopen a replay; a refused write
 * refuses the call (the worker retries with a fresh nonce).
 */
export const workerNonces = new StringKeyspace<{ job: string; nonce: string }>(strictCluster, {
  keyPattern: "video-analysis/worker-nonce/:job/:nonce",
  defaultExpiry: expireInMinutes(15),
});
