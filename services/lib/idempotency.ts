import { APIError } from "encore.dev/api";
import type { StructKeyspace } from "encore.dev/storage/cache";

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
 * A small in-process copy of recent results, per keyspace: the cache is allkeys-lru (and the
 * local dev / CI cache evicts early), so a replay a few seconds later could miss and run the write
 * twice. Production runs one instance, so this catches the common retry. Bounded: 500 entries per
 * keyspace, bodies up to 16 KiB, 24 h (the cache's own expiry).
 */
const LOCAL_MAX = 500;
const LOCAL_BODY_MAX = 16 * 1024;
const LOCAL_TTL_MS = 24 * 3_600_000;
const local = new WeakMap<object, Map<string, { body: string; at: number }>>();

function localOf(store: object): Map<string, { body: string; at: number }> {
  let m = local.get(store);
  if (!m) local.set(store, (m = new Map()));
  return m;
}

const localKey = (k: IdempotencyKey) => `${k.tenant}\u0000${k.op}\u0000${k.key}`;

/** Test hook: forget the in-process copies (a test that simulates a lost cache entry). */
export function forgetLocalIdempotency(store: object): void {
  local.delete(store);
}

export async function idempotent<T>(
  store: StructKeyspace<IdempotencyKey, IdempotencyRecord>,
  scope: { tenant: string | null; op: string; key: string | undefined },
  run: () => Promise<T>,
): Promise<T> {
  if (!scope.key) throw APIError.invalidArgument("Idempotency-Key header is required");
  if (!KEY.test(scope.key))
    throw APIError.invalidArgument("Idempotency-Key must be 8–128 characters [A-Za-z0-9_.:-]");
  const k: IdempotencyKey = { tenant: scope.tenant ?? "-", op: scope.op, key: scope.key };
  let hit: IdempotencyRecord | undefined;
  try {
    hit = await store.get(k);
  } catch {
    hit = undefined; // cache unavailable: run the write (best effort)
  }
  if (hit) return JSON.parse(hit.body) as T;
  const mem = localOf(store);
  const lk = localKey(k);
  const near = mem.get(lk);
  if (near && Date.now() - near.at < LOCAL_TTL_MS) return JSON.parse(near.body) as T;
  const result = await run();
  const body = JSON.stringify(result ?? null);
  try {
    await store.set(k, { body });
  } catch {
    // best effort
  }
  if (body.length <= LOCAL_BODY_MAX) {
    mem.delete(lk);
    mem.set(lk, { body, at: Date.now() });
    if (mem.size > LOCAL_MAX) mem.delete(mem.keys().next().value!);
  }
  return result;
}
