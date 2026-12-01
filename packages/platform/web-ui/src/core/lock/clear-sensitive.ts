import type { QueryClient } from "@tanstack/react-query";

/*
 * While the page is locked nothing of it is behind the lock screen (ui.md "Lock screen"): the
 * routes unmount, and the cached answers of sensitive reads go too. A read is sensitive when the
 * endpoint registry made it so (`gcTime: 0` and `meta.persist: false`: medical, safeguarding,
 * pickup photos and the like; packages/academorix/api/src/core/endpoint-registry.ts). In-flight reads
 * of them are cancelled first, so none lands in the cache after it was cleared. Everything else
 * stays, so the page comes back at once after unlocking.
 */

/** The parts of a cached query this reads. */
export interface QueryLike {
  options: { gcTime?: number };
  meta?: Record<string, unknown> | undefined;
}

export function isSensitiveQuery(q: QueryLike): boolean {
  return q.options.gcTime === 0 || q.meta?.persist === false;
}

/** Cancel and remove every sensitive query; returns how many were removed. */
export async function clearSensitiveQueries(qc: QueryClient): Promise<number> {
  const removed = qc.getQueryCache().findAll({ predicate: isSensitiveQuery }).length;
  await qc.cancelQueries({ predicate: isSensitiveQuery });
  qc.removeQueries({ predicate: isSensitiveQuery });
  return removed;
}
