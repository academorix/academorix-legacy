import type { StructKeyspace } from "encore.dev/storage/cache";

import { coded } from "./errors";

/*
 * Idempotency for writes. Every write carries an `Idempotency-Key` header; the first
 * successful response is stored for 24h per (tenant, operation, key) and replayed for a
 * repeat. The store is the cache (best-effort under eviction): money movements must also
 * keep their own durable idempotency table.
 *
 * Each service declares its keyspace in its own cache.ts:
 *   new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
 *     keyPattern: "idem/:tenant/:op/:key", defaultExpiry: expireInHours(24) })
 */

export interface IdempotencyKey {
  tenant: string;
  op: string;
  key: string;
}

export interface IdempotencyRecord {
  body: string;
}

const KEY = /^[A-Za-z0-9_.:-]{8,128}$/;

/*
 * A small in-process copy of recent results: the cache is allkeys-lru (and the local dev / CI
 * cache evicts early), so a replay a few seconds later could miss and run the write twice.
 * Production runs one instance, so this catches the common retry. One LRU for the whole process,
 * bounded by bytes (2 MiB in all, bodies up to 8 KiB) and by the cache's own 24 h expiry — the
 * instance has 512 MiB.
 */
const LOCAL_BYTES_MAX = 2 * 1024 * 1024;
const LOCAL_BODY_MAX = 8 * 1024;
const LOCAL_TTL_MS = 24 * 3_600_000;
const local = new Map<string, { body: string; at: number }>();
let localBytes = 0;
const storeIds = new WeakMap<object, number>();
let nextStoreId = 0;

function localKey(store: object, k: IdempotencyKey): string {
  let id = storeIds.get(store);
  if (id === undefined) storeIds.set(store, (id = nextStoreId++));
  return `${id}\u0000${k.tenant}\u0000${k.op}\u0000${k.key}`;
}

function forget(lk: string) {
  const v = local.get(lk);
  if (!v) return;
  local.delete(lk);
  localBytes -= v.body.length;
}

function remember(lk: string, body: string) {
  if (body.length > LOCAL_BODY_MAX) return;
  forget(lk);
  local.set(lk, { body, at: Date.now() });
  localBytes += body.length;
  while (localBytes > LOCAL_BYTES_MAX) forget(local.keys().next().value!);
}

/** Test hook: forget the in-process copies (a test that simulates a lost cache entry). */
export function forgetLocalIdempotency(store: object): void {
  const id = storeIds.get(store);
  if (id === undefined) return;
  for (const lk of local.keys()) if (lk.startsWith(`${id}\u0000`)) forget(lk);
}

export async function idempotent<T>(
  store: StructKeyspace<IdempotencyKey, IdempotencyRecord>,
  scope: { tenant: string | null; op: string; key: string | undefined },
  run: () => Promise<T>,
): Promise<T> {
  if (!scope.key)
    throw coded.invalidArgument("idempotency_key_required", "Idempotency-Key header is required");
  if (!KEY.test(scope.key))
    throw coded.invalidArgument(
      "idempotency_key_invalid",
      "Idempotency-Key must be 8–128 characters [A-Za-z0-9_.:-]",
    );
  const k: IdempotencyKey = { tenant: scope.tenant ?? "-", op: scope.op, key: scope.key };
  let hit: IdempotencyRecord | undefined;
  try {
    hit = await store.get(k);
  } catch {
    hit = undefined; // cache unavailable: run the write (best effort)
  }
  if (hit) return JSON.parse(hit.body) as T;
  const lk = localKey(store, k);
  const near = local.get(lk);
  if (near && Date.now() - near.at < LOCAL_TTL_MS) return JSON.parse(near.body) as T;
  const result = await run();
  const body = JSON.stringify(result ?? null);
  try {
    await store.set(k, { body });
  } catch {
    // best effort
  }
  remember(lk, body);
  return result;
}
