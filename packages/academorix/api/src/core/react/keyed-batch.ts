/*
 * A small keyed micro-batcher (staff official photos, 2026-11-14): many `load(key)` calls made
 * within one short window become ONE `fetch(keys)` call, and each caller gets the result for its
 * own key. Avatar components keep one hook per avatar while the network sees one request per
 * screen.
 *
 *   - Keys collect for `waitMs` (default 10 ms) after the first one, or until `max` distinct keys
 *     (default 200) are waiting — then the batch is sent at once.
 *   - A batch that has been sent is never joined: a later call starts the next batch.
 *   - The same key twice in one batch is fetched once; both callers get the same answer.
 *   - A key the fetch leaves out resolves to `undefined` (nothing to show); a failed fetch rejects
 *     every caller of that batch with the same error.
 *
 * Pure: no React, no timers of its own beyond the injectable `schedule`.
 */

export interface KeyedBatcherOptions<K, V> {
  /** One request for many keys; absent keys mean "none". */
  fetch: (keys: K[]) => Promise<ReadonlyMap<K, V>>;
  /** How long a batch waits for more keys after its first one (ms). */
  waitMs?: number;
  /** Most distinct keys in one batch; reaching it sends the batch at once. */
  max?: number;
  /** Timer seam for tests. Returns a cancel function. */
  schedule?: (run: () => void, ms: number) => () => void;
}

export interface KeyedBatcher<K, V> {
  load(key: K): Promise<V | undefined>;
}

interface Waiter<V> {
  resolve: (v: V | undefined) => void;
  reject: (e: unknown) => void;
}

const defaultSchedule = (run: () => void, ms: number) => {
  const t = setTimeout(run, ms);
  return () => clearTimeout(t);
};

export function createKeyedBatcher<K, V>(opts: KeyedBatcherOptions<K, V>): KeyedBatcher<K, V> {
  const waitMs = opts.waitMs ?? 10;
  const max = Math.max(1, opts.max ?? 200);
  const schedule = opts.schedule ?? defaultSchedule;
  type Batch = { waiters: Map<K, Waiter<V>[]>; cancel: (() => void) | null; sent: boolean };
  let open: Batch | null = null;

  const send = (batch: Batch) => {
    if (batch.sent) return;
    batch.sent = true;
    if (open === batch) open = null;
    batch.cancel?.();
    const keys = [...batch.waiters.keys()];
    // A fetch that throws synchronously still rejects its callers (never a stuck promise).
    Promise.resolve()
      .then(() => opts.fetch(keys))
      .then(
        (found) => {
          for (const [k, ws] of batch.waiters) for (const w of ws) w.resolve(found.get(k));
        },
        (e: unknown) => {
          for (const ws of batch.waiters.values()) for (const w of ws) w.reject(e);
        },
      );
  };

  return {
    load(key) {
      return new Promise<V | undefined>((resolve, reject) => {
        if (!open) {
          const batch: Batch = { waiters: new Map(), cancel: null, sent: false };
          open = batch;
          batch.cancel = schedule(() => send(batch), waitMs);
        }
        const batch = open;
        const list = batch.waiters.get(key);
        if (list) list.push({ resolve, reject });
        else batch.waiters.set(key, [{ resolve, reject }]);
        if (batch.waiters.size >= max) send(batch);
      });
    },
  };
}
