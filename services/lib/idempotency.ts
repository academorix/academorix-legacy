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
  const result = await run();
  try {
    await store.set(k, { body: JSON.stringify(result ?? null) });
  } catch {
    // best effort
  }
  return result;
}
