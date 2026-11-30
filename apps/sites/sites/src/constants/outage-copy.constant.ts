/*
 * The copy of each host's last public answer that an isolate keeps for an API outage, and when it
 * may be served (site-visibility). Pure (no Next imports), so a node test drives it
 * (scripts/__tests__/site-visibility.test.mjs); src/functions/site.function.ts wires it to the shared data cache.
 *
 * The copy lives in one isolate's memory, but a mode switch's purge (POST /api/revalidate) reaches
 * one isolate only: every other isolate would still hold the old public copy. So each copy is kept
 * with the host's STAMP: a value the shared data cache holds under the host's tag (`site:<host>`)
 * and makes anew whenever that tag is purged. Before a copy is served the stamp is read again; a
 * different stamp means the host was purged after the copy was kept (a mode switch, or a publish),
 * and the copy is dropped. No stamp (the shared cache can't be read, or there is none: every read
 * then makes a new one) means no copy: an outage then shows the outage page, never a public copy
 * of a site that may have stopped being public.
 *
 * The stamp is read BEFORE the answer it is kept with: a purge between the two leaves the copy
 * with the older stamp, so it is dropped, never kept as current.
 */

/** The kept copies of one isolate. */
export interface OutageCopies<T> {
  /** Keep `value` as `host`'s outage copy, under the stamp read before it was fetched. */
  keep(host: string, value: T, stamp: string): void;
  /** `host`'s copy while `stamp` (read now) is the one it was kept under; else dropped, undefined. */
  servable(host: string, stamp: string | null): T | undefined;
  /** Drop `host`'s copy (it is not live, or its hosts were purged here). */
  delete(host: string): void;
}

export function outageCopies<T>(): OutageCopies<T> {
  const kept = new Map<string, { value: T; stamp: string }>();
  return {
    keep(host, value, stamp) {
      kept.set(host, { value, stamp });
    },
    servable(host, stamp) {
      const copy = kept.get(host);
      if (!copy) return undefined;
      if (stamp === null || stamp !== copy.stamp) {
        kept.delete(host);
        return undefined;
      }
      return copy.value;
    },
    delete(host) {
      kept.delete(host);
    },
  };
}

/**
 * `lookup()`'s answer for `host`, kept as its outage copy under `stamp` (read by the caller BEFORE
 * calling this). When the lookup fails with an outage (`isOutage`), the kept copy if `stamp` still
 * matches it, else the failure. Any other failure (the host is not live) drops the copy and is
 * rethrown. Without a stamp nothing is kept.
 */
export async function withOutageCopy<T>(
  copies: OutageCopies<T>,
  host: string,
  stamp: string | null,
  lookup: () => Promise<T>,
  isOutage: (e: unknown) => boolean,
): Promise<T> {
  let value: T;
  try {
    value = await lookup();
  } catch (e) {
    if (!isOutage(e)) {
      copies.delete(host);
      throw e;
    }
    const kept = copies.servable(host, stamp);
    if (kept === undefined) throw e;
    return kept;
  }
  if (stamp === null) copies.delete(host);
  else copies.keep(host, value, stamp);
  return value;
}
