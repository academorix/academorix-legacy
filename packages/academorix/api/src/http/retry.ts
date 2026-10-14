/*
 * Retries for the transport: 429 (rate limited) and 503 (unavailable) only, with exponential
 * backoff plus jitter, honouring `Retry-After`. Safe for writes because every write carries an
 * Idempotency-Key and the server replays the first result; a 429 / 503 means nothing ran.
 */

export interface RetryOptions {
  /** Retries after the first attempt. Default 3. */
  retries?: number;
  /** First backoff in ms (doubles each time, ±50% jitter). Default 300. */
  baseDelayMs?: number;
  /** Cap for any single wait, `Retry-After` included. Default 5000. */
  maxDelayMs?: number;
  /** Injected in tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injected in tests (0..1). */
  random?: () => number;
}

/** The generated client always calls `fetcher(url, init)` with a string URL. */
export type UrlFetch = (url: string, init?: RequestInit) => Promise<Response>;

const RETRYABLE = new Set([429, 503]);

/** `Retry-After` as seconds or an HTTP date → ms, or null. */
export function retryAfterMs(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const secs = Number(value);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

export function backoffMs(attempt: number, opts: RetryOptions = {}): number {
  const base = opts.baseDelayMs ?? 300;
  const jitter = 0.5 + (opts.random ?? Math.random)();
  return Math.min(opts.maxDelayMs ?? 5000, Math.round(base * 2 ** attempt * jitter));
}

/** Wraps `fetch` so 429 / 503 answers are retried. Other statuses and network errors return / throw as-is. */
export function retryingFetch(inner: UrlFetch, opts: RetryOptions = {}): UrlFetch {
  const retries = opts.retries ?? 3;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  return async (input, init) => {
    for (let attempt = 0; ; attempt++) {
      const res = await inner(input, init);
      if (!RETRYABLE.has(res.status) || attempt >= retries) return res;
      const hinted = retryAfterMs(res.headers.get("retry-after"));
      const wait = Math.min(opts.maxDelayMs ?? 5000, hinted ?? backoffMs(attempt, opts));
      await res.body?.cancel().catch(() => undefined);
      await sleep(wait);
    }
  };
}
