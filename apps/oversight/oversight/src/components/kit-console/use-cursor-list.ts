import {
  useOversightInfiniteList,
  type PagedCall,
  type PagedInput,
  type PagedItem,
} from "@academorix/oversight-api/react";
import { useCallback, useMemo } from "react";

import {
  footState,
  snapshotOf,
  type FootState,
  type PageOf,
} from "@/functions/cursor-list.function";

import { DEFAULT_PAGE_SIZE, useTableMemory, type PageSize } from "./table-memory";

/*
 * A list read a cursor page at a time, for `ResourceTable` and the other list screens: the first
 * page is the remembered page size ("20 per page"), "Load more" asks for the page after the last
 * one with the server's cursor, and a changed filter, sort or search is a new query key, so the
 * list starts again at its first page. Rows, `total` and `hasMore` are the server's; a screen
 * never sorts, filters or counts them again.
 */

export interface CursorPaging {
  pageSize: PageSize;
  setPageSize: (size: PageSize) => void;
  /** The foot's state: more to load, loading, a following page that failed, or the end. */
  foot: FootState;
  hasMore: boolean;
  /** Rows loaded so far and pages in (the sentinel stops asking by itself after a few). */
  loaded: number;
  pages: number;
  /** The server's count of every row that matches. */
  total: number | undefined;
  loadMore: () => void;
  /** The failed following page, asked for again. */
  retryMore: () => void;
  /** A refresh of the rows failed: what shows is older than the server's answer (`updatedAt`). */
  refreshFailed: boolean;
  /** When the rows were last answered (ms since the epoch); `0` before the first answer. */
  updatedAt: number;
  refresh: () => void;
}

export function useCursorList<K extends PagedCall>(
  root: string,
  method: K,
  input: Omit<PagedInput<K>, "limit">,
  options: {
    /** Key of the table's saved layout: the page size lives there. */
    tableId: string;
    getId: (row: PagedItem<K>) => string;
    enabled?: boolean;
    keepPrevious?: boolean;
    /** The first page's size when the person has not chosen one (a public page keeps its own). */
    defaultPageSize?: PageSize;
  },
) {
  const [mem, remember] = useTableMemory(options.tableId);
  const pageSize = mem.pageSize ?? options.defaultPageSize ?? DEFAULT_PAGE_SIZE;
  const q = useOversightInfiniteList(
    root,
    method,
    { ...input, limit: pageSize } as unknown as PagedInput<K>,
    { enabled: options.enabled, keepPrevious: options.keepPrevious ?? true },
  );
  const { getId } = options;
  const snap = useMemo(
    () => snapshotOf(q.data?.pages as unknown as PageOf<PagedItem<K>>[] | undefined, getId),
    [q.data, getId],
  );
  const nextFailed = q.isFetchNextPageError;
  const foot = footState({
    hasMore: q.hasNextPage,
    fetchingNext: q.isFetchingNextPage,
    nextFailed,
  });
  const { fetchNextPage, refetch } = q;
  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage]);
  const setPageSize = useCallback((size: PageSize) => remember({ pageSize: size }), [remember]);

  const paging: CursorPaging = {
    pageSize,
    setPageSize,
    foot,
    hasMore: snap.hasMore,
    loaded: snap.rows.length,
    pages: snap.pages,
    total: snap.total,
    loadMore,
    retryMore: loadMore,
    refreshFailed: q.isError && !nextFailed && q.data !== undefined,
    updatedAt: q.dataUpdatedAt,
    refresh: () => void refetch(),
  };
  const resource = {
    query: {
      // A failed following page is the foot's to show, not an error of the whole list.
      isError: q.isError && !nextFailed,
      error: q.error,
      isFetching: q.isFetching && !q.isFetchingNextPage,
      isPaused: q.fetchStatus === "paused",
      refetch: () => void refetch(),
    },
    rows: q.data ? snap.rows : undefined,
    total: snap.total,
    hasMore: snap.hasMore,
    updatedAt: q.dataUpdatedAt,
  };
  // The head of the list (its figures, what the caller may do) is the first page's: it is the one
  // the query's own filters made, and later pages never replace it.
  const first = q.data?.pages[0];
  // What `QueryState` takes, for a list that is not a table (the audit log, the register's cards).
  const state = {
    data: resource.rows,
    isPending: q.isPending,
    isError: resource.query.isError,
    error: q.error,
    refetch: resource.query.refetch,
    // A read that waits for the network says so; a refresh that failed is the foot's to say.
    fetchStatus: q.fetchStatus,
    dataUpdatedAt: q.dataUpdatedAt,
  };
  return { query: q, resource, paging, first, state };
}
