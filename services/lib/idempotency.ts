import { createHash } from "node:crypto";

import type { StructKeyspace } from "encore.dev/storage/cache";

import type { AuthData } from "./auth-data";
import { coded } from "./errors";

/*
 * Idempotency for writes. Every write carries an `Idempotency-Key` header; the first
 * successful response is stored for 24h per (tenant, operation, CALLER, key) and replayed for a
 * repeat by the same caller. The store is the cache (best-effort under eviction): money
 * movements must also keep their own durable idempotency table.
 *
 * Rules for callers (issue register C-37):
 *  1. AUTHORISE BEFORE calling `idempotent()` in NEW code, and always where the stored body is
 *     sensitive. A replay returns the stored body without running `run()`, so a check inside
 *     `run()` is skipped on a replay. Because the key is per caller (rule 2), a replay only ever
 *     returns the caller's OWN earlier answer, which makes a check left inside the callback a
 *     weaker problem (a member whose rights were since withdrawn re-reads their own earlier
 *     answer within 24 h), not a cross-member leak. Older callbacks that still authorise inside
 *     are listed by `node packages/academorix/cli/bin/academorix.mjs api idem-sweep [path]` (heuristic) and are swept by
 *     service (services/platform is clear, ACA-830); grep for "idem-sweep" to find this note. Do
 *     not add to that list. A not-found left inside a callback for the row's own existence, after
 *     the caller was authorised in front of the helper, carries `idem-sweep: checked`; a check
 *     that IS the write (a one-time code verified and spent) carries
 *     `idem-sweep: the check is the write`.
 *  2. The key is per caller. `scope.actor` is required (use `idempotencyActor(a)` with the
 *     AuthData; `"-"` only for a genuinely actor-less system call). Two members who send the same
 *     Idempotency-Key for the same operation never see each other's stored response. The actor and
 *     the client key are hashed together into the cache key, so a record written before actors
 *     existed (key = the raw client key) can never match.
 *  3. Do NOT store a signed or expiring link (upload / download URL) in the result. Return a
 *     stable outcome (ids, status) and build the link after the helper returns, so a replay
 *     mints a fresh link for the caller who is asking (see tenancy/staff-photos.ts).
 *
 * Each service declares its keyspace in its own cache.ts (the pattern is unchanged; the `key`
 * field carries the hash of actor + client key):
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
  /** Hash of the caller the body was produced for; a record without it (older format) never matches. */
  actor?: string;
}

/**
 * The caller part of the key, from AuthData. Distinct for: the member's own session (`usr_…`);
 * an academy API key (the key acts as its creator, but AuthData carries no key id, so the
 * creator's own calls and the key's calls are kept apart as `usr_…~api_key`); a support
 * Impersonation Session (`usr_…~support:ims_…`: AuthData.userID is the member being acted as, and
 * `actingFor.sessionID` tells the operator's session from the member's own calls and from any
 * other operator session).
 */
export function idempotencyActor(
  a: Pick<AuthData, "userID"> & Partial<Pick<AuthData, "method" | "actingFor">>,
): string {
  if (a.actingFor) return `${a.userID}~support:${a.actingFor.sessionID}`;
  if (a.method === "api_key") return `${a.userID}~api_key`;
  return a.userID;
}

/** Cache key field: a hash of the caller and the client's key (fixed length, no separators to clash). */
function callerKey(actor: string, key: string): string {
  return createHash("sha256").update(`${actor}\u0000${key}`).digest("hex");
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

/** Test hook: drop one stored result (cache entry and in-process copy), as if the cache lost it. */
export async function forgetIdempotency(
  store: StructKeyspace<IdempotencyKey, IdempotencyRecord>,
  scope: { tenant: string | null; op: string; actor: string; key: string },
): Promise<void> {
  const k: IdempotencyKey = {
    tenant: scope.tenant ?? "-",
    op: scope.op,
    key: callerKey(scope.actor, scope.key),
  };
  await store.delete(k);
  forget(localKey(store, k));
}

export async function idempotent<T>(
  store: StructKeyspace<IdempotencyKey, IdempotencyRecord>,
  scope: { tenant: string | null; op: string; actor: string; key: string | undefined },
  run: () => Promise<T>,
): Promise<T> {
  if (!scope.key)
    throw coded.invalidArgument("idempotency_key_required", "Idempotency-Key header is required");
  if (!KEY.test(scope.key))
    throw coded.invalidArgument(
      "idempotency_key_invalid",
      "Idempotency-Key must be 8–128 characters [A-Za-z0-9_.:-]",
    );
  if (!scope.actor) throw new Error("idempotent(): scope.actor is required (use idempotencyActor)");
  const actor = callerKey(scope.actor, "actor");
  const k: IdempotencyKey = {
    tenant: scope.tenant ?? "-",
    op: scope.op,
    key: callerKey(scope.actor, scope.key),
  };
  let hit: IdempotencyRecord | undefined;
  try {
    hit = await store.get(k);
  } catch {
    hit = undefined; // cache unavailable: run the write (best effort)
  }
  if (hit && hit.actor === actor) return JSON.parse(hit.body) as T;
  const lk = localKey(store, k);
  const near = local.get(lk);
  if (near && Date.now() - near.at < LOCAL_TTL_MS) return JSON.parse(near.body) as T;
  const result = await run();
  const body = JSON.stringify(result ?? null);
  try {
    await store.set(k, { body, actor });
  } catch {
    // best effort
  }
  remember(lk, body);
  return result;
}
