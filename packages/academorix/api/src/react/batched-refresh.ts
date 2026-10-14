import type { QueryClient } from "@tanstack/react-query";

/**
 * Returns a function that invalidates `keys` once per microtask, however often it is called —
 * writes that land in the same tick (a bulk action, a save + its follow-up) share one refresh.
 */
export function batchedRefresh(
  qc: Pick<QueryClient, "invalidateQueries">,
  keys: readonly string[],
): () => void {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      for (const key of keys) void qc.invalidateQueries({ queryKey: [key] });
    });
  };
}

/**
 * True for a mutation that changed data. Refine runs its auth actions as mutations too, and
 * `useOnError` fires one (`["auth", "onError"]`) for EVERY failed read. Refreshing on those
 * turned one 403 into a refetch → 403 → onError → refetch loop (≈1,500 requests a page).
 */
export function isDataWrite(mutationKey: readonly unknown[] | undefined): boolean {
  return mutationKey?.[0] !== "auth";
}

/**
 * Cross-resource consistency: every successful data write invalidates `keys`, batched per
 * tick. Returns the unsubscribe.
 */
export function refreshOnWrites(
  qc: Pick<QueryClient, "invalidateQueries" | "getMutationCache">,
  keys: readonly string[],
): () => void {
  const refresh = batchedRefresh(qc, keys);
  return qc.getMutationCache().subscribe((event) => {
    if (
      event.type === "updated" &&
      event.action.type === "success" &&
      isDataWrite(event.mutation.options.mutationKey)
    )
      refresh();
  });
}
