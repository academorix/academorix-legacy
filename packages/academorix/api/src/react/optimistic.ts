import type { QueryClient, QueryKey } from "@tanstack/react-query";

/*
 * The shared optimistic-update primitive (spec 051 §84, row 12.22): spread the result into a
 * `useMutation` options object. `onMutate` cancels in-flight reads under `roots` (so a late
 * response can't overwrite the patch), snapshots every cached query under them, then runs
 * `apply` to patch the cache. `onError` puts the snapshot back. The caller's `onSettled`
 * invalidation stays the authority; this only makes the screen answer at once.
 */

export interface OptimisticContext {
  before: [QueryKey, unknown][];
}

export function optimisticUpdate<I>(
  qc: QueryClient,
  roots: readonly QueryKey[],
  /** Patch the cache with `qc.setQueryData` / `setQueriesData`. Return `false` to skip. */
  apply: (input: I) => boolean | void,
) {
  return {
    onMutate: async (input: I): Promise<OptimisticContext> => {
      await Promise.all(roots.map((queryKey) => qc.cancelQueries({ queryKey })));
      const before = roots.flatMap((queryKey) => qc.getQueriesData({ queryKey }));
      return { before: apply(input) === false ? [] : before };
    },
    onError: (_error: unknown, _input: I, ctx: OptimisticContext | undefined) => {
      for (const [key, data] of ctx?.before ?? []) qc.setQueryData(key, data);
    },
  };
}
