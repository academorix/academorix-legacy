import type { ReactNode } from "react";

import { Empty, PageHeader, RefreshAction, SearchBox, Toolbar } from "@/ui";

/*
 * The shell of an Ops list screen (sweep piece 10): the page header with its refresh action, an
 * optional row of KPI tiles, the search box (and any other filters) in one toolbar, then the empty
 * state or the grid. The screen keeps what is its own: it loads its query (and returns `Loading` /
 * `LoadError` while that has no data), filters its rows, builds its columns and passes the grid as
 * `children`.
 */
export function ListScreen({
  title,
  description,
  query,
  actions,
  kpis,
  search,
  filters,
  isEmpty,
  emptyText,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** The screen's query: the refresh action shows its fetching state and reloads it. */
  query: { isFetching: boolean; refetch: () => unknown };
  /** More header actions, shown after Refresh. */
  actions?: ReactNode;
  /** A `KpiTiles` row between the header and the toolbar. */
  kpis?: ReactNode;
  search?: { label: string; value: string; onChange: (value: string) => void };
  /** Other controls in the toolbar, after the search box. */
  filters?: ReactNode;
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
      {search || filters ? (
        <Toolbar>
          {search ? <SearchBox {...search} /> : null}
          {filters}
        </Toolbar>
      ) : null}
      {isEmpty ? <Empty>{emptyText}</Empty> : children}
    </div>
  );
}
