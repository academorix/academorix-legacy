import { createHash } from "node:crypto";
import { currentRequest } from "encore.dev";
import { APIError } from "encore.dev/api";
import { expireInMinutes, type StructKeyspace } from "encore.dev/storage/cache";
import { getAuthData } from "~encore/auth";

/*
 * Idempotency for writes. Every write carries an `Idempotency-Key` header; the first
 * successful response is stored for 24h per (tenant, operation, key) and replayed for a
 * repeat. The store is the cache (best-effort under eviction): money movements must also
 * keep their own durable idempotency table.
 *
 * CXF-009: the record remembers who sent the key and a hash of the request, so another caller
 * or a changed body under a reused key is refused instead of replayed; the key is reserved
 * before the write runs, so a parallel duplicate (double click, retry while in flight) waits
 * for the first in this process or is told to retry from another one.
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
  /** The caller (user id, "-" for system) and request hash that wrote it; absent on old rows. */
  caller?: string;
  hash?: string;
  /** A reservation while the first request runs (no body yet). */
  pending?: boolean;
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
const local = new Map<string, { body: string; at: number; caller: string; hash: string }>();
/** Requests running now in this process, by local key: a parallel duplicate awaits the first. */
const inflight = new Map<string, { caller: string; hash: string; done: Promise<string> }>();
const PENDING_TTL = expireInMinutes(2);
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

function remember(lk: string, body: string, caller: string, hash: string) {
  if (body.length > LOCAL_BODY_MAX) return;
  forget(lk);
  local.set(lk, { body, at: Date.now(), caller, hash });
  localBytes += body.length;
  while (localBytes > LOCAL_BYTES_MAX) forget(local.keys().next().value!);
}

/** Test hook: forget the in-process copies (a test that simulates a lost cache entry). */
export function forgetLocalIdempotency(store: object): void {
  const id = storeIds.get(store);
  if (id === undefined) return;
  for (const lk of local.keys()) if (lk.startsWith(`${id}\u0000`)) forget(lk);
}

function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined && k !== "idempotencyKey")
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`;
}

/** Who is calling and a hash of what they sent (path params + body), from the request context. */
function fingerprint(): { caller: string; hash: string } {
  let caller = "-";
  let hash = "";
  try {
    caller = getAuthData()?.userID ?? "-";
  } catch {
    // outside a request (job, test): system caller
  }
  try {
    const req = currentRequest();
    if (req?.type === "api-call")
      hash = createHash("sha256")
        .update(canonical({ p: req.pathParams, b: req.parsedPayload ?? null }))
        .digest("hex");
  } catch {
    // no request context: no hash check
  }
  return { caller, hash };
}

function check(r: { caller?: string; hash?: string }, f: { caller: string; hash: string }) {
  // Rows written before CXF-009 carry neither: replay them as before.
  if (r.caller !== undefined && r.caller !== f.caller)
    throw APIError.failedPrecondition("This Idempotency-Key was used for a different request");
  if (r.hash && f.hash && r.hash !== f.hash)
    throw APIError.failedPrecondition("This Idempotency-Key was used for a different request");
}

// Retryable (clients back off and resend), not `aborted`, which clients read as a final refusal.
const inProgress = () =>
  APIError.unavailable("This request is already being processed — try again in a moment");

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
  const f = fingerprint();
  const lk = localKey(store, k);
  const running = inflight.get(lk);
  if (running) {
    check(running, f);
    return JSON.parse(await running.done) as T;
  }
  if (hit && !hit.pending) {
    check(hit, f);
    return JSON.parse(hit.body) as T;
  }
  const near = local.get(lk);
  if (near && Date.now() - near.at < LOCAL_TTL_MS) {
    check(near, f);
    return JSON.parse(near.body) as T;
  }
  if (hit?.pending) throw inProgress();
  // Reserve the key (another instance may be running the same request).
  if (typeof store.setIfNotExists === "function")
    try {
      await store.setIfNotExists(k, { body: "", pending: true, ...f }, { expiry: PENDING_TTL });
    } catch (e) {
      let now: IdempotencyRecord | undefined;
      try {
        now = await store.get(k);
      } catch {
        now = undefined;
      }
      if (now?.pending) throw inProgress();
      if (now) {
        check(now, f);
        return JSON.parse(now.body) as T;
      }
      void e; // cache unavailable: run the write (best effort)
    }
  let settle!: (body: string) => void;
  let fail!: (e: unknown) => void;
  const done = new Promise<string>((res, rej) => {
    settle = res;
    fail = rej;
  });
  done.catch(() => undefined); // a failure is reported to the first caller; waiters rethrow it
  inflight.set(lk, { ...f, done });
  let result: T;
  try {
    result = await run();
  } catch (e) {
    inflight.delete(lk);
    fail(e);
    try {
      await store.delete(k);
    } catch {
      // the reservation expires on its own
    }
    throw e;
  }
  const body = JSON.stringify(result ?? null);
  try {
    await store.set(k, { body, ...f });
  } catch {
    // best effort
  }
  remember(lk, body, f.caller, f.hash);
  inflight.delete(lk);
  settle(body);
  return result;
}
