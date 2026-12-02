/*
 * A list read a cursor page at a time, for `ResourceTable` and the other list parts: the first
 * page is the remembered page size ("20 per page"), "Load more" asks for the page after the last
 * one with the server's cursor, and a changed filter, sort or search is a new query key, so the
 * list starts again at its first page. Rows, `total` and `hasMore` are the server's; a screen
 * never sorts, filters or counts them again.
 *
 * The kit holds no product API: the app runs its own infinite query (TanStack Query's shape) with
 * the page size from `useCursorPageSize` and hands it to `useCursorListView`, which makes the
 * paging, the table's resource and the state a non-table list draws. Moved from
 * apps/oversight/oversight/src/components/kit-console/use-cursor-list.ts (ACA-1292); Oversight's
 * `hooks/use-cursor-list.ts` wires its API in.
 */
import { useCallback, useMemo } from "react";

import { footState, snapshotOf, type FootState, type PageOf } from "../cursor-list";
import { DEFAULT_PAGE_SIZE, type PageSize } from "../table-memory";
import { useTableMemory } from "./use-table-memory";

/** The paging of a list, for its foot and its page size control. */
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

/** What the kit reads of the app's infinite query (TanStack Query's `useInfiniteQuery` result). */
export interface InfiniteListQuery<T> {
  data?: { pages: readonly PageOf<T>[] };
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  isError: boolean;
  error: unknown;
  isFetching: boolean;
  isPending: boolean;
  fetchStatus: "fetching" | "paused" | "idle";
  dataUpdatedAt: number;
  fetchNextPage: () => unknown;
  refetch: () => unknown;
}

/** The read behind a `ResourceTable` and the rows it answered. */
export interface CursorResource<T> {
  query: {
    /** A failed following page is the foot's to show, not an error of the whole list. */
    isError: boolean;
    error: unknown;
    isFetching: boolean;
    isPaused: boolean;
    refetch: () => void;
  };
  rows: readonly T[] | undefined;
  total: number | undefined;
  hasMore: boolean;
  updatedAt: number;
}

/** What a list that is not a table (an audit log, a register's cards) hands its query state. */
export interface CursorQueryState<T> {
  data: readonly T[] | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
  /** A read that waits for the network says so; a refresh that failed is the foot's to say. */
  fetchStatus: "fetching" | "paused" | "idle";
  dataUpdatedAt: number;
}

/**
 * A list's page size: the person's choice for this table, else the caller's default, else 20.
 *
 * @param tableId - the table whose layout keeps the choice
 * @param defaultPageSize - the first page's size when the person has not chosen one
 * @returns the page size and the way to change it (remembered per table)
 */
export function useCursorPageSize(
  tableId: string,
  defaultPageSize?: PageSize,
): readonly [PageSize, (size: PageSize) => void] {
  const [mem, remember] = useTableMemory(tableId);
  const pageSize = mem.pageSize ?? defaultPageSize ?? DEFAULT_PAGE_SIZE;
  const setPageSize = useCallback((size: PageSize) => remember({ pageSize: size }), [remember]);
  return [pageSize, setPageSize] as const;
}

/**
 * The paging, the table's resource and the query state of a list read a cursor page at a time.
 *
 * @param q - the app's infinite query, asked with `pageSize` as its limit
 * @param options.getId - a row's id (a row that came twice is kept once)
 * @param options.pageSize - the page size the query was asked with (`useCursorPageSize`)
 * @param options.setPageSize - changes it
 * @returns `{ paging, resource, state }`
 */
export function useCursorListView<T>(
  q: InfiniteListQuery<T>,
  options: {
    getId: (row: T) => string;
    pageSize: PageSize;
    setPageSize: (size: PageSize) => void;
  },
): { paging: CursorPaging; resource: CursorResource<T>; state: CursorQueryState<T> } {
  const { getId, pageSize, setPageSize } = options;
  const snap = useMemo(() => snapshotOf(q.data?.pages, getId), [q.data, getId]);
  const nextFailed = q.isFetchNextPageError;
  const foot = footState({
    hasMore: q.hasNextPage,
    fetchingNext: q.isFetchingNextPage,
    nextFailed,
  });
  const { fetchNextPage, refetch } = q;
  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage]);
  const again = useCallback(() => void refetch(), [refetch]);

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
    refresh: again,
  };
  const resource: CursorResource<T> = {
    query: {
      isError: q.isError && !nextFailed,
      error: q.error,
      isFetching: q.isFetching && !q.isFetchingNextPage,
      isPaused: q.fetchStatus === "paused",
      refetch: again,
    },
    rows: q.data ? snap.rows : undefined,
    total: snap.total,
    hasMore: snap.hasMore,
    updatedAt: q.dataUpdatedAt,
  };
  const state: CursorQueryState<T> = {
    data: resource.rows,
    isPending: q.isPending,
    isError: resource.query.isError,
    error: q.error,
    refetch: again,
    fetchStatus: q.fetchStatus,
    dataUpdatedAt: q.dataUpdatedAt,
  };
  return { paging, resource, state };
}
