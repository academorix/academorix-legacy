/**
 * Backoff for 429 (rate limit) and 503 (EPTS timeline being computed, or a
 * transient outage). `Retry-After` is honoured when present — it's a hint, so
 * we keep backing off if the next attempt still fails.
 */
import { FootbarHttpError } from "./errors";

export interface RetryOptions {
  /** Total attempts including the first. Default 5. */
  maxAttempts?: number;
  /** Base delay without a Retry-After (ms), doubled per attempt with jitter. Default 1000. */
  baseDelayMs?: number;
  /** Upper bound for any single wait (ms). Default 5 min. */
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Called before each wait — e.g. to show "Footbar is preparing the timeline…". */
  onRetry?: (info: { attempt: number; waitMs: number; status: number }) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** `Retry-After` as seconds: delta-seconds or an HTTP date. Null when absent/garbled. */
export function parseRetryAfter(
  value: string | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!value) return null;
  const t = value.trim();
  if (/^\d+$/.test(t)) return Number(t);
  const at = Date.parse(t);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.ceil((at - now.getTime()) / 1000));
}

export const isRetryable = (status: number) => status === 429 || status === 503;

export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  o: RetryOptions = {},
): Promise<T> {
  const max = o.maxAttempts ?? 5;
  const base = o.baseDelayMs ?? 1000;
  const cap = o.maxDelayMs ?? 300_000;
  const sleep = o.sleep ?? defaultSleep;
  const random = o.random ?? Math.random;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      if (!(e instanceof FootbarHttpError) || !isRetryable(e.status) || attempt >= max) throw e;
      const backoff = base * 2 ** (attempt - 1) * (0.8 + random() * 0.4);
      // With Retry-After: wait at least that long; on later attempts keep growing.
      const waitMs = Math.min(
        cap,
        e.retryAfterS !== null
          ? Math.max(e.retryAfterS * 1000, attempt > 1 ? backoff : 0)
          : backoff,
      );
      o.onRetry?.({ attempt, waitMs, status: e.status });
      await sleep(waitMs);
    }
  }
}
