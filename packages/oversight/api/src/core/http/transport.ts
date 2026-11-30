/*
 * The HTTP transport of the Oversight adapter: one place that knows how a request travels
 * (apps/academorix/docs/src/internal/specs/oversight-api.md section 7, "Wire protocol") and nothing about any call. The adapter
 * (`adapter.ts`) turns a call into a `TransportRequest` from the route table; this file sends it.
 *
 * What it does, for every call:
 *
 * - JSON in and out, `credentials: "include"` (the session is a host-only `HttpOnly` cookie the
 *   browser keeps: this code never reads, stores or sends a token itself), `Accept-Language` from an
 *   injected getter, `X-Request-Id` (a UUID, the same for every attempt of one call, echoed into
 *   `ApiError.requestId` when the server sends none), `X-Oversight-Request: 1` on every call that is
 *   not a `GET` (the CSRF header, 7.8.1), `Idempotency-Key`, `If-Match` and `If-None-Match` when the
 *   request has them;
 * - a timeout (`AbortSignal.timeout`) combined with the caller's `signal`: a caller's abort rejects
 *   with `CancelledError` (never retried, never an `ApiError`), a timeout rejects with the typed
 *   `NetworkError` (`unavailable`, `kind: "network"`);
 * - the answer: `2xx` is the parsed body (`204` and an empty body are `undefined`, `202` is the body
 *   too: a job to poll or a `PendingApprovalAnswer`), anything else goes through `apiErrorFromWire`
 *   (status map, envelope, `reason`, `details`, `Retry-After`); a fetch that threw is
 *   `networkError(cause)`;
 * - a `401` is not swallowed: `onUnauthenticated(reason)` is called once per burst of 401s and the call
 *   still rejects with the `ApiError`.
 *
 * RETRY OWNERSHIP (7.7). The transport retries a `GET`, and only a `GET`, on 502, 503, 504, a network
 * failure and a timeout, `retry.retries` times (default 1, at most 2) with exponential backoff and
 * jitter, honouring `Retry-After` up to `retry.maxRetryAfterMs`. It never retries a write: the person
 * presses again and the intent's idempotency key makes that safe. An error the transport owned is
 * marked `retryHandled` and `attempts`, and `isRetryableError` (react-query's rule in
 * `react/hooks.ts`) refuses it, so a failing read is tried 1 + retries times in all, never
 * `(1 + retries) x 3`. Everything the transport did not retry (an `aborted` answer, a read that is a
 * `POST`, a transport with `retry: false`) is still react-query's.
 */
import {
  ApiError,
  CancelledError,
  NetworkError,
  apiErrorFromWire,
  networkError,
  sessionEndReason,
} from "../errors";
import type { SessionEndReason } from "../../contracts/auth";
import { newIdempotencyKey } from "../idempotency";

export type TransportVerb = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RetryPolicy {
  /** Retries of a `GET` after its first try (0 to 2; more is clamped to 2). Default 1. */
  retries: number;
  /** The first backoff in milliseconds; each retry doubles it. Default 300. */
  baseDelayMs: number;
  /** The longest backoff in milliseconds. Default 4000. */
  maxDelayMs: number;
  /** A `Retry-After` longer than this is not slept: the error is final and carries `retryAfterSeconds`. Default 5000. */
  maxRetryAfterMs: number;
}

export const DEFAULT_RETRY: RetryPolicy = {
  retries: 1,
  baseDelayMs: 300,
  maxDelayMs: 4000,
  maxRetryAfterMs: 5000,
};

export const DEFAULT_TIMEOUT_MS = 30_000;
/** 401s closer together than this are one burst: `onUnauthenticated` is called for the first only. */
export const DEFAULT_UNAUTHENTICATED_BURST_MS = 2000;

/** What `onUnauthenticated` is told: why the session ended when the 401 says, and the error itself. */
export type UnauthenticatedHandler = (
  reason: SessionEndReason | undefined,
  error: ApiError,
) => void;

export interface TransportOptions {
  /** The API's base: a path the page's host proxies (`/api`) or an absolute URL. No trailing slash needed. */
  baseUrl: string;
  /** Default: the global `fetch`, looked up at every call. */
  fetch?: typeof globalThis.fetch;
  /** A request id per call. Default: a UUID. */
  getRequestId?: () => string;
  /** The screen's language for `Accept-Language`; return `undefined` to send none. */
  language?: () => string | undefined;
  /** Default 30 000. Each attempt has its own timeout. */
  timeoutMs?: number;
  /** `false` turns the transport's retries off (react-query's rule then applies to a read). */
  retry?: false | Partial<RetryPolicy>;
  /** Called once per burst of 401s (see `unauthenticatedBurstMs`). The call still rejects. */
  onUnauthenticated?: UnauthenticatedHandler;
  unauthenticatedBurstMs?: number;
  /** For tests. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
  now?: () => number;
}

export interface TransportRequest {
  method: TransportVerb;
  /** The route's path with its parameters filled in and encoded, starting with `/` (`pathFor`). */
  path: string;
  /** Fields of the query string; see `encodeQuery`. */
  query?: Readonly<Record<string, unknown>>;
  /** The JSON body. Never carries `idempotencyKey`. */
  body?: unknown;
  idempotencyKey?: string;
  ifMatch?: string;
  ifNoneMatch?: string;
  signal?: AbortSignal;
  /** Overrides the transport's timeout for this call. */
  timeoutMs?: number;
  /** A 401 of this call is its own answer (a probe, a public call): do not call `onUnauthenticated`. */
  ignoreUnauthenticated?: boolean;
}

export interface TransportResponse {
  /** `200`, `201`, `202`, `204`, or `304` (only when the request had `ifNoneMatch`). */
  status: number;
  /** The parsed JSON body; `undefined` for `204`, `304` and an empty body. */
  body: unknown;
  headers: Headers;
  requestId: string;
  /** How many times the request was sent (1 unless a `GET` was retried). */
  attempts: number;
}

export interface Transport {
  readonly baseUrl: string;
  send(request: TransportRequest): Promise<TransportResponse>;
}

/* ------------------------------------------------------------------ query */

/** One value of a query field as text; `undefined` when it has none. */
function queryText(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : undefined;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
  return JSON.stringify(value);
}

/**
 * The query string of a request (no leading `?`). `undefined`, `null` and non-finite numbers are
 * skipped, an array is repeated (`a=1&a=2`, an empty array is skipped), a `Date` is its ISO string,
 * a boolean is `true` or `false`, a number is its decimal text and an object is its JSON. Names and
 * values are percent-encoded; the order of the object's keys is kept.
 */
export function encodeQuery(query: Readonly<Record<string, unknown>> | undefined): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query ?? {})) {
    for (const item of Array.isArray(value) ? value : [value]) {
      const text = queryText(item);
      if (text !== undefined) params.append(name, text);
    }
  }
  return params.toString();
}

/* ------------------------------------------------------------------ signals */

/** A signal that fires when any of the given ones does. */
function anySignal(signals: readonly (AbortSignal | undefined)[]): AbortSignal | undefined {
  const list = signals.filter((s): s is AbortSignal => s !== undefined);
  if (list.length === 0) return undefined;
  if (list.length === 1) return list[0];
  const native = (AbortSignal as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  if (typeof native === "function") return native.call(AbortSignal, list);
  const controller = new AbortController();
  for (const s of list) {
    if (s.aborted) {
      controller.abort(s.reason);
      break;
    }
    s.addEventListener("abort", () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}

function timeoutSignal(ms: number): AbortSignal {
  const native = (AbortSignal as { timeout?: (ms: number) => AbortSignal }).timeout;
  if (typeof native === "function") return native.call(AbortSignal, ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException("The call timed out.", "TimeoutError")), ms);
  return controller.signal;
}

const isAbortLike = (e: unknown) =>
  e instanceof CancelledError ||
  (typeof e === "object" &&
    e !== null &&
    "name" in e &&
    ((e as { name?: unknown }).name === "AbortError" ||
      (e as { name?: unknown }).name === "CancelledError"));

/** Waits `ms`, or rejects with `CancelledError` the moment `signal` aborts. */
function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new CancelledError());
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new CancelledError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/* ------------------------------------------------------------------ transport */

const RETRYABLE_STATUS = new Set([502, 503, 504]);

const badResponse = (message: string, requestId: string) =>
  new ApiError("unavailable", message, [], "bad_response", requestId);

/** The same error with the client's request id, when the server sent none. */
function withRequestId(error: ApiError, requestId: string): ApiError {
  if (error.requestId) return error;
  return new ApiError(
    error.code,
    error.message,
    error.details,
    error.reason,
    requestId,
    error.retryAfterSeconds,
  );
}

type Attempt =
  | { ok: true; status: number; body: unknown; headers: Headers }
  | { ok: false; error: ApiError; retryable: boolean };

export function createTransport(options: TransportOptions): Transport {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const policy: RetryPolicy | null =
    options.retry === false
      ? null
      : {
          ...DEFAULT_RETRY,
          ...options.retry,
          retries: Math.max(0, Math.min(2, Math.floor(options.retry?.retries ?? 1))),
        };
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now;
  const burstMs = options.unauthenticatedBurstMs ?? DEFAULT_UNAUTHENTICATED_BURST_MS;
  let lastUnauthenticatedAt = Number.NEGATIVE_INFINITY;

  function notifyUnauthenticated(error: ApiError): void {
    const at = now();
    const first = at - lastUnauthenticatedAt >= burstMs;
    lastUnauthenticatedAt = at;
    if (!first || !options.onUnauthenticated) return;
    try {
      options.onUnauthenticated(sessionEndReason(error), error);
    } catch {
      // A handler that throws must not change what the call answers.
    }
  }

  function headersFor(request: TransportRequest, requestId: string): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-Request-Id": requestId,
    };
    const language = options.language?.();
    if (language) headers["Accept-Language"] = language;
    if (request.method !== "GET") headers["X-Oversight-Request"] = "1";
    if (request.body !== undefined) headers["Content-Type"] = "application/json";
    if (request.idempotencyKey) headers["Idempotency-Key"] = request.idempotencyKey;
    if (request.ifMatch) headers["If-Match"] = request.ifMatch;
    if (request.ifNoneMatch) headers["If-None-Match"] = request.ifNoneMatch;
    return headers;
  }

  async function attemptOnce(request: TransportRequest, requestId: string): Promise<Attempt> {
    const timeoutMs = request.timeoutMs ?? options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timeout = timeoutSignal(timeoutMs);
    const signal = anySignal([request.signal, timeout]);
    const query = encodeQuery(request.query);
    const url = `${baseUrl}${request.path}${query ? `?${query}` : ""}`;
    const doFetch = options.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    let status: number;
    let headers: Headers;
    let text: string;
    try {
      const res = await doFetch(url, {
        method: request.method,
        headers: headersFor(request, requestId),
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
        credentials: "include",
        signal,
      });
      status = res.status;
      headers = res.headers;
      text = status === 204 || status === 304 ? "" : await res.text();
    } catch (e) {
      // The caller's own abort wins over everything else.
      if (request.signal?.aborted) throw new CancelledError();
      if (timeout.aborted)
        return {
          ok: false,
          retryable: true,
          error: new NetworkError(
            `The server did not answer in ${Math.ceil(timeoutMs / 1000)} s.`,
            e,
          ),
        };
      if (isAbortLike(e)) throw new CancelledError();
      return { ok: false, retryable: true, error: networkError(e) };
    }

    let body: unknown;
    let parsed = true;
    if (text.trim() !== "") {
      try {
        body = JSON.parse(text);
      } catch {
        parsed = false;
      }
    }
    if (status >= 200 && status < 300) {
      if (!parsed)
        return {
          ok: false,
          retryable: false,
          error: badResponse("The server's answer was not JSON.", requestId),
        };
      return { ok: true, status, body, headers };
    }
    if (status === 304 && request.ifNoneMatch)
      return { ok: true, status, body: undefined, headers };
    const error = withRequestId(
      apiErrorFromWire(status, parsed ? body : undefined, headers, now()),
      headers.get("X-Request-Id") || requestId,
    );
    return { ok: false, retryable: RETRYABLE_STATUS.has(status), error };
  }

  async function send(request: TransportRequest): Promise<TransportResponse> {
    const requestId = (options.getRequestId ?? newIdempotencyKey)();
    const retries = request.method === "GET" && policy ? policy.retries : 0;
    for (let attempt = 1; ; attempt += 1) {
      if (request.signal?.aborted) throw new CancelledError();
      const outcome = await attemptOnce(request, requestId);
      if (outcome.ok)
        return {
          status: outcome.status,
          body: outcome.body,
          headers: outcome.headers,
          requestId,
          attempts: attempt,
        };

      const { error } = outcome;
      const owned = outcome.retryable && retries > 0 && policy !== null;
      let delay: number | null = null;
      if (owned && attempt <= retries) {
        const wanted = error.retryAfterSeconds;
        if (wanted !== undefined) {
          delay = wanted * 1000 <= policy.maxRetryAfterMs ? wanted * 1000 : null;
        } else {
          const cap = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** (attempt - 1));
          delay = Math.round(cap * (0.5 + 0.5 * random()));
        }
      }
      if (delay !== null) {
        await sleep(delay, request.signal);
        continue;
      }
      error.attempts = attempt;
      // Whoever retried (or refused to, for a long Retry-After) owns the retry: nobody retries it again.
      if (owned) error.retryHandled = true;
      if (error.code === "unauthenticated" && !request.ignoreUnauthenticated)
        notifyUnauthenticated(error);
      throw error;
    }
  }

  return { baseUrl, send };
}
