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
