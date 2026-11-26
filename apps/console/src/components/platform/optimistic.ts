import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import {
  overlayClear,
  overlayRead,
  overlaySet,
  patchWithRollback,
  type Overlay,
} from "./optimistic-model";

/**
 * The console's shared optimistic-update primitive (row 12.22). Pure rules in
 * `optimistic-model.ts`.
 *
 * `useOptimisticOverlay`: show a value for a record while its write is in flight. The write's own
 * query refresh (the `use*` mutation hooks invalidate) takes over when it lands; on a failure the
 * entry is dropped and the screen shows the server's value again. The returned promise rejects with
 * the write's error so the caller still toasts it.
 */
export function useOptimisticOverlay<V>() {
  const [overlay, setOverlay] = useState<Overlay<V>>(() => new Map());

  const read = useCallback(
    (id: string, fallback: V) => overlayRead(overlay, id, fallback),
    [overlay],
  );

  const run = useCallback(
    async <R>(id: string, value: V, write: () => Promise<R> | R): Promise<R> => {
      setOverlay((o) => overlaySet(o, id, value));
      try {
        return await write();
      } finally {
        setOverlay((o) => overlayClear(o, id, value));
      }
    },
    [],
  );

  return { overlay, read, run, pending: overlay.size > 0 };
}

/** Where a cached query keeps the list an optimistic patch changes. */
export interface CachedList<D, T> {
  items: (data: D) => readonly T[];
  withItems: (data: D, items: readonly T[]) => D;
  idOf: (item: T) => string;
}

/**
 * Patch one item of a cached list right away; returns the rollback, which restores that item only.
 * In-flight fetches of the query are cancelled so they cannot overwrite the patch with stale data.
 */
export function useOptimisticCachePatch() {
  const qc = useQueryClient();
  return useCallback(
    <D, T>(key: QueryKey, list: CachedList<D, T>, id: string, patch: (item: T) => T) => {
      void qc.cancelQueries({ queryKey: key });
      const data = qc.getQueryData<D>(key);
      if (data === undefined) return () => {};
      const { next, rollback } = patchWithRollback(list.items(data), list.idOf, id, patch);
      qc.setQueryData<D>(key, list.withItems(data, next));
      return () => {
        qc.setQueryData<D>(key, (d) =>
          d === undefined ? d : list.withItems(d, rollback(list.items(d))),
        );
      };
    },
    [qc],
  );
}
