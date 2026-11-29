/*
 * Bounded concurrency for the demo-world seed (owner decision 2026-10-18, lowered 2026-10-24 for the
 * 512 MiB production instance: at most 2 internal RPCs in flight at once). The staging seed crashed twice on 2026-10-18 when the App Run
 * instance restarted mid-run under the parallel RPC burst (cbc6fc6270:docs/history/HANDOVER.md §0 item 1); the
 * seed's fan-outs (per-service purges and coverage counts, per-team boards) go through
 * `mapLimit` so a run is at most DEMO_RPC_LIMIT calls wide, never unbounded like Promise.all.
 */

/**
 * At most this many internal RPCs of a demo-world run are in flight at once. 2 everywhere that
 * serves traffic; backend.yml's seed-coverage job (a test box, no instance to protect) widens it
 * with the DEMO_RPC_LIMIT environment variable (1-16). Encore environments never set it.
 */
export const DEMO_RPC_LIMIT = rpcLimit(process.env.DEMO_RPC_LIMIT);

function rpcLimit(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 16 ? n : 2;
}

/**
 * `fn` over every item with at most `limit` calls in flight; the results keep the input order
 * (like `Promise.all(items.map(fn))`, but bounded). The first rejection stops starting new
 * work and propagates once the in-flight calls settle.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!Number.isInteger(limit) || limit < 1)
    throw new Error(`mapLimit: limit must be a positive integer, got ${limit}`);
  const results: R[] = Array.from({ length: items.length });
  let next = 0;
  let failure: unknown;
  const worker = async (): Promise<void> => {
    while (failure === undefined) {
      const i = next++;
      if (i >= items.length) return;
      try {
        results[i] = await fn(items[i] as T, i);
      } catch (e) {
        failure ??= e;
        return;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failure !== undefined) throw failure;
  return results;
}
