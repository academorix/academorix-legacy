import type { ReactNode } from "react";

import {
  Empty,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  SearchBox,
  Toolbar,
} from "@/components/ui";

/*
 * The shell of an Ops list screen (sweep piece 10): the page header with its refresh action, an
 * optional row of KPI tiles, the search box (and any other filters) in one toolbar, then the empty
 * state or the grid. The screen keeps what is its own: it loads its query, filters its rows, builds
 * its columns and passes the grid as `children`. A screen that returns `Loading` / `LoadError` itself
 * before this one passes a query that is neither pending nor failed; a screen that keeps its header
 * while loading passes `isPending` / `isError` and gets `Loading` / `LoadError` in place of the grid.
 */
export function ListScreen({
  title,
  description,
  query,
  actions,
  kpis,
  beforeToolbar,
  search,
  filters,
  notice,
  after,
  isEmpty,
  emptyText,
  children,
}: {
  title: string;
  description?: ReactNode;
  /**
   * The screen's query: the refresh action shows its fetching state and reloads it; while it is
   * pending or failed the body is `Loading` or `LoadError` (retrying it) instead of the grid.
   */
  query: { isFetching: boolean; refetch: () => unknown; isPending?: boolean; isError?: boolean };
  /** More header actions, shown after Refresh. */
  actions?: ReactNode;
  /** A `KpiTiles` row between the header and the toolbar. */
  kpis?: ReactNode;
  /** A control row above the toolbar (a source switch). */
  beforeToolbar?: ReactNode;
  search?: { label: string; value: string; onChange: (value: string) => void };
  /** Other controls in the toolbar, after the search box. */
  filters?: ReactNode;
  /** A note between the toolbar and the grid. */
  notice?: ReactNode;
  /** What follows the grid: a detail drawer, a dialog. */
  after?: ReactNode;
  isEmpty: boolean;
  emptyText: string;
  /** The grid, shown when the list is not empty. */
  children: ReactNode;
}) {
  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={query.isFetching} onRefresh={() => void query.refetch()} />
            {actions}
          </>
        }
        description={description}
        title={title}
      />
      {kpis}
      {beforeToolbar}
      {search || filters ? (
        <Toolbar>
          {search ? <SearchBox {...search} /> : null}
          {filters}
        </Toolbar>
      ) : null}
      {notice}
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <LoadError onRetry={() => void query.refetch()} />
      ) : isEmpty ? (
        <Empty>{emptyText}</Empty>
      ) : (
        children
      )}
      {after}
    </div>
  );
}
