/*
 * Drop a pay link from the mutation cache (HIGH RISK, a bearer secret). The pay link's URL is the
 * answer of `useCreateInvoicePaymentLink`, which keeps a settled mutation for the default 5 minutes
 * (the hook has no `gcTime: 0`: owed to the api package). `reset()` only detaches this screen's
 * observer; the settled mutation, with the URL in its `state.data`, stays in the cache. So when
 * the link is hidden or its panel leaves, every cached mutation whose answer is that link is
 * removed. No React import here.
 */

/** The part of the query client's mutation cache this helper uses. */
export interface MutationCacheLike {
  getAll(): readonly { state: { data?: unknown } }[];
  remove(mutation: never): void;
}

/** Remove the cached mutations that hold this link's URL; returns how many were removed. */
export function dropPayLinkMutations(cache: MutationCacheLike, url: string | null): number {
  if (!url) return 0;
  let removed = 0;
  for (const m of cache.getAll()) {
    const data = m.state.data as { url?: unknown } | undefined;
    if (data && data.url === url) {
      cache.remove(m as never);
      removed += 1;
    }
  }
  return removed;
}
