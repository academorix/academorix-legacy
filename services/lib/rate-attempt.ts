import { decideWindow, secondsToWindowEnd, type WindowRule } from "./rate-window";

/*
 * One attempt under a miss-only limit, counted ATOMICALLY. No Encore import, so plain Vitest tests
 * it (`rate-attempt.test.ts`); `rate-limit.ts` `takeAttempt` drives it over a service's keyspace.
 *
 * A read of the count, then the check, then a write (`spent`, then `countMiss`) lets every attempt
 * that arrives in the gap read the same count: a burst of concurrent guesses all pass a limit
 * meant for a few. Here an attempt is ONE increment of the counter, and the count it answers
 * already holds this attempt: only the attempts that fit are let through, however many arrive at
 * once. One over the allowance is refused and taken back off (a refused try never lengthens a
 * wait). An attempt that turns out right is refunded (`refund`), so only misses stay counted and a
 * visitor who types it right is never slowed. A store that errors REFUSES: this limit fails closed.
 */

/** What an attempt needs of the counter (an Encore `IntKeyspace` is one). */
export interface AttemptStore<K> {
  increment(key: K, delta?: number): Promise<number>;
  decrement(key: K, delta?: number): Promise<number>;
  get(key: K): Promise<number | undefined>;
}

export interface Attempt {
  allowed: boolean;
  /** Seconds until one more attempt may fit (0 when allowed). */
  retryAfter: number;
  /** Take an allowed attempt back off the counter (it was right, or never checked). Never throws. */
  refund(): Promise<void>;
}

const nothing = async (): Promise<void> => undefined;

/**
 * Count one attempt on `key` (and read `previousKey`, the previous window, for a sliding rule) and
 * decide on the count the increment answered. `onStoreError` hears a store failure (the caller
 * logs it); the attempt is then refused.
 */
export async function attemptOnce<K>(
  store: AttemptStore<K>,
  rule: WindowRule,
  key: K,
  previousKey: K | null,
  now: number,
  onStoreError: (err: unknown) => void = () => undefined,
): Promise<Attempt> {
  const refused = (retryAfter: number): Attempt => ({
    allowed: false,
    retryAfter,
    refund: nothing,
  });
  let n: number;
  try {
    n = await store.increment(key, 1);
  } catch (err) {
    onStoreError(err);
    return refused(secondsToWindowEnd(now, rule.windowMs));
  }
  let counted = true;
  const refund = async (): Promise<void> => {
    if (!counted) return;
    counted = false;
    try {
      await store.decrement(key, 1);
    } catch {
      // Left counted: the limit is then a little stricter, never looser.
    }
  };
  let previous = 0;
  if (rule.sliding && previousKey !== null) {
    try {
      previous = (await store.get(previousKey)) ?? 0;
    } catch (err) {
      onStoreError(err);
      await refund();
      return refused(secondsToWindowEnd(now, rule.windowMs));
    }
  }
  const d = decideWindow(rule, n, previous, now);
  if (!d.allowed) {
    await refund();
    return refused(d.retryAfter);
  }
  return { allowed: true, retryAfter: 0, refund };
}
