/*
 * A list read a cursor page at a time over Oversight's API, for `ResourceTable` and the other list
 * screens. The paging rules, the table's resource and the page size are the shared kit's
 * (`@academorix/console-kit` `useCursorPageSize` / `useCursorListView`, ACA-1292); this wires
 * `useOversightInfiniteList` in and keeps the first page with its own type (its figures, what the
 * caller may do). Rows, `total` and `hasMore` are the server's; a screen never sorts, filters or
 * counts them again.
 */
import {
  useOversightInfiniteList,
  type PagedCall,
  type PagedInput,
  type PagedItem,
} from "@academorix/oversight-api/react";
import {
  useCursorListView,
  useCursorPageSize,
  type InfiniteListQuery,
  type PageSize,
} from "@academorix/console-kit";

export type { CursorPaging } from "@academorix/console-kit";

/**
 * One Oversight list, a cursor page at a time.
 *
 * @param root - the API root of the list
 * @param method - the paged call
 * @param input - the call's input without its `limit` (the page size is the table's)
 * @param options.tableId - key of the table's saved layout: the page size lives there
 * @param options.getId - a row's id
 * @param options.enabled - ask only while true
 * @param options.keepPrevious - keep the old rows on screen while a new query loads (default true)
 * @param options.defaultPageSize - the first page's size when the person has not chosen one
 * @returns the query, the table's resource, the paging, the first page and the query state
 */
export function useCursorList<K extends PagedCall>(
  root: string,
  method: K,
  input: Omit<PagedInput<K>, "limit">,
  options: {
    tableId: string;
    getId: (row: PagedItem<K>) => string;
    enabled?: boolean;
    keepPrevious?: boolean;
    defaultPageSize?: PageSize;
  },
) {
  const [pageSize, setPageSize] = useCursorPageSize(options.tableId, options.defaultPageSize);
  const q = useOversightInfiniteList(
    root,
    method,
    { ...input, limit: pageSize } as unknown as PagedInput<K>,
    { enabled: options.enabled, keepPrevious: options.keepPrevious ?? true },
  );
  const { paging, resource, state } = useCursorListView<PagedItem<K>>(
    q as unknown as InfiniteListQuery<PagedItem<K>>,
    { getId: options.getId, pageSize, setPageSize },
  );
  // The head of the list (its figures, what the caller may do) is the first page's: it is the one
  // the query's own filters made, and later pages never replace it.
  const first = q.data?.pages[0];
  return { query: q, resource, paging, first, state };
}
