// Local copy: to be replaced by the shared UI kit after launch (see apps/academorix/console/src/components/dashboard/crud/resource-table.tsx and apps/academorix/console/src/components/dashboard/crud/types.ts)
import { ArrowDown, ArrowUp, Ellipsis } from "@gravity-ui/icons";
import {
  Button,
  Card,
  Checkbox,
  Description,
  Dropdown,
  Label,
  SearchField,
  Separator,
  Skeleton,
  Table,
} from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { CardRow } from "@/components/card-row/card-row";
import { MenuButton } from "@/components/menu-button/menu-button";
import { selectionNote, skeletonRows } from "@/functions/cursor-list.function";
import { useDensity } from "@/functions/density.function";
import { useFmt } from "@/functions/format.function";
import { useT } from "@/components/i18n/i18n";
import { OfflineState, StaleLine } from "@/components/stale-line/stale-line";

import { ColumnCustomizer } from "./column-customizer";
import { EmptyState } from "./empty-state";
import { ErrorState } from "./error-state";
import { ALL, Filters, type ResourceFilter } from "./filters";
import { IconButton } from "./icon-button";
import { InlineHelp, type InlineHelpContent } from "./inline-help";
import { usePublishListOrder } from "./record-pager";
import { LoadMoreFoot, PageSizePicker } from "./load-more-foot";
import { useTableMemory } from "./table-memory";
import type { CursorPaging } from "./use-cursor-list";
import { useIsDesktopTable } from "@academorix/console-kit";

/*
 * Oversight's list view, after the console's `ResourceTable`: the HeroUI Table from 768 px and
 * a stacked card list below it, with one toolbar (search, the Filters control with its chips,
 * the column customizer), sortable headers with `aria-sort`, a row actions menu, the page size
 * and "Show more" in the foot, and loading, empty, filtered-empty and error states.
 *
 * What differs from the console, because every list here is paged, filtered and sorted by the
 * server (reach and privacy are decided there, never in a screen):
 *   - the page owns search, filters, sort and the page size, and hands the table its rows;
 *   - a header sorts only when its column says the server can (`sortable: true`);
 *   - selection is optional (`selection`): the page keeps the chosen ids (across pages) and draws
 *     its own bulk bar; there is no export, saved view, density switch or column drag here.
 */

export type Direction = "ascending" | "descending";
export interface SortState {
  column: string;
  direction: Direction;
}

/** A table column. `cell` renders it; the server sorts it when `sortable` is set. */
export interface ResourceColumn<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** The server can order the list by this column. Off unless said. */
  sortable?: boolean;
  align?: "start" | "end";
  minWidth?: number;
  /** The row header and the card title on small screens. Exactly one column should set it. */
  isPrimary?: boolean;
  /** Can the column be hidden from the Columns menu? Defaults to true (never for the primary). */
  hideable?: boolean;
  defaultHidden?: boolean;
  /** Slot in the stacked card view (below md). Defaults: primary is the title, else a field. */
  card?: "subtitle" | "field" | "status" | false;
  /** An info icon after the header's words. */
  help?: InlineHelpContent;
}

/** A per-row action. */
export interface RowAction<T> {
  id: string;
  label: string;
  icon?: ReactNode;
  tone?: "danger";
  onAction: (row: T) => void;
  /** Hide the action for rows where this returns false. Absent: always shown. */
  isAvailable?: (row: T) => boolean;
}

export interface ResourceTableProps<T> {
  /** The read behind the list and the rows it answered (`undefined` until the first answer). */
  resource: {
    query: {
      isError: boolean;
      error: unknown;
      isFetching: boolean;
      /** The read waits for the network (`fetchStatus === "paused"`). */
      isPaused?: boolean;
      refetch: () => unknown;
    };
    rows: readonly T[] | undefined;
    /** Rows matching the query on the server, across every page. */
    total?: number;
    /** The server has more rows of this list than it sent. */
    hasMore?: boolean;
    /** When the rows were last answered (ms): a refresh that failed says how old they are. */
    updatedAt?: number;
  };
  columns: readonly ResourceColumn<T>[];
  getRowId: (row: T) => string;
  /** Accessible name of the grid. */
  ariaLabel: string;
  /** Names a row for its actions menu ("Actions for Ace Tennis Club"). */
  rowTitle: (row: T) => string;
  /** The page's search word; absent hides search. */
  search?: { value: string; onChange: (value: string) => void; label: string };
  filters?: readonly ResourceFilter[];
  /** "Clear all" and "Clear filters": every filter and the search back to nothing. */
  onClearAll?: () => void;
  rowActions?: readonly RowAction<T>[];
  /** Shown when the list has no rows at all (not merely no matches). */
  empty?: { title: string; description?: ReactNode; action?: ReactNode };
  /** What the filtered-empty state says under its title, in place of the general hint. */
  noMatchHint?: ReactNode;
  /** Key of the saved layout (page size, columns) and of the order a record drawer steps through. */
  tableId: string;
  sort?: SortState;
  onSortChange?: (sort: SortState) => void;
  /** The page's paging (`useCursorList`): page size, "Load more" and the server's count. */
  paging?: CursorPaging;
  /** The line in the foot, in place of "Showing N of M". */
  summary?: ReactNode;
  /** Narrowest the grid gets before it scrolls sideways in its own box. */
  minWidth?: number;
  /**
   * Row selection for a list with bulk actions: the ids chosen, kept by the page across pages.
   * A checkbox column (and a checkbox on each card below 768 px) turns on.
   */
  selection?: { selected: ReadonlySet<string>; onChange: (next: Set<string>) => void };
  /**
   * What the whole row opens (the target its name button opens): a click, Enter and, in a list
   * with no selection, Space. The row gets the hand, hover, pressed, focus and selected looks.
   * The name button inside stays a button of its own and does not fire the row as well.
   */
  onRowAction?: (row: T) => void;
  /** Rows for which this is false have no row target (no hand, no focus stop). Absent: all rows. */
  rowOpens?: (row: T) => boolean;
}

function RowMenu<T>({
  row,
  title,
  actions,
}: {
  row: T;
  title: string;
  actions: readonly RowAction<T>[];
}) {
  const t = useT();
  const shown = actions.filter((a) => a.isAvailable?.(row) ?? true);
  if (shown.length === 0) return null;
  // Dangerous actions sit in their own section, below a divider.
  const safe = shown.filter((a) => a.tone !== "danger");
  const danger = shown.filter((a) => a.tone === "danger");
  const label = t("oversight.kit.table.actionsFor", { name: title });
  const item = (a: RowAction<T>) => (
    <Dropdown.Item
      key={a.id}
      id={a.id}
      textValue={a.label}
      variant={a.tone === "danger" ? "danger" : undefined}
    >
      {a.icon}
      <Label>{a.label}</Label>
    </Dropdown.Item>
  );
  return (
    <MenuButton
      className="min-w-[220px]"
      label={label}
      renderTrigger={(open) => (
        <IconButton label={label} onPress={open}>
          <Ellipsis aria-hidden className="size-4" />
        </IconButton>
      )}
      onAction={(key) => shown.find((a) => a.id === key)?.onAction(row)}
    >
      <Dropdown.Section>{safe.map(item)}</Dropdown.Section>
      {safe.length && danger.length ? <Separator /> : null}
      {danger.length ? <Dropdown.Section>{danger.map(item)}</Dropdown.Section> : null}
    </MenuButton>
  );
}

/** Sorting for the card view, where there are no column headers to press. */
function SortMenu<T>({
  columns,
  sort,
  onSort,
}: {
  columns: readonly ResourceColumn<T>[];
  sort?: SortState;
  onSort: (sort: SortState) => void;
}) {
  const t = useT();
  const sortable = columns.filter((c) => c.sortable);
  if (!sortable.length) return null;
  const current = sortable.find((c) => c.id === sort?.column);
  const Arrow = sort?.direction === "descending" ? ArrowDown : ArrowUp;
  return (
    <MenuButton
      label={t("oversight.kit.table.sort")}
      renderTrigger={(open) => (
        <Button size="sm" variant="ghost" onPress={open}>
          {current
            ? t("oversight.kit.table.sortBy", { column: current.header })
            : t("oversight.kit.table.sort")}
          {current ? <Arrow aria-hidden className="size-3.5" /> : null}
        </Button>
      )}
      onAction={(key) => {
        const id = String(key);
        onSort({
          column: id,
          direction:
            sort?.column === id && sort.direction === "ascending" ? "descending" : "ascending",
        });
      }}
    >
      {sortable.map((c) => (
        <Dropdown.Item key={c.id} id={c.id} textValue={c.header}>
          <Label>{c.header}</Label>
          {sort?.column === c.id ? (
            <Description>
              {sort.direction === "ascending"
                ? t("oversight.kit.table.ascending")
                : t("oversight.kit.table.descending")}
            </Description>
          ) : null}
        </Dropdown.Item>
      ))}
    </MenuButton>
  );
}

function LoadingRows({ label }: { label: string }) {
  // More, thinner rows where the person chose a denser list.
  const { density } = useDensity();
  return (
    <div aria-busy="true" aria-label={label} className="space-y-3 p-4" role="status">
      {Array.from({ length: skeletonRows(density) }, (_, i) => (
        <Skeleton key={i} className="h-11 w-full rounded-control" />
      ))}
    </div>
  );
}

export function ResourceTable<T>({
  resource,
  columns: declared,
  getRowId,
  ariaLabel,
  rowTitle,
  search,
  filters = [],
  onClearAll,
  rowActions = [],
  empty,
  noMatchHint,
  tableId,
  sort,
  onSortChange,
  paging,
  summary,
  minWidth = 720,
  selection,
  onRowAction,
  rowOpens,
}: ResourceTableProps<T>) {
  const t = useT();
  const { n, time } = useFmt();
  const viewportDesktop = useIsDesktopTable();
  // The table needs most of its width: in a box much narrower than that (a tablet, the Assistant
  // docked beside the page) the rows are cards, never a table cut at the card's edge.
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState<number>();
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => setBoxWidth(el.clientWidth));
    watch.observe(el);
    setBoxWidth(el.clientWidth);
    return () => watch.disconnect();
  }, []);
  // Cards only when the box is really too narrow: a table may give up a sixth of its width (its
  // columns wrap a little more) before it stops being a table, and it never scrolls for that.
  const desktop = viewportDesktop && (boxWidth === undefined || boxWidth >= minWidth * 0.85);
  const { query, rows, total, updatedAt } = resource;

  // Per browser, per table: which columns are hidden (table-memory).
  const [mem, remember] = useTableMemory(tableId);
  const hidden = useMemo(
    () => new Set(mem.hidden ?? declared.filter((c) => c.defaultHidden).map((c) => c.id)),
    [mem.hidden, declared],
  );
  const primary = declared.find((c) => c.isPrimary) ?? declared[0];
  const visible = declared.filter((c) => c === primary || !hidden.has(c.id));

  // The order a record drawer opened from this list steps through.
  const ids = useMemo(() => (rows ?? []).map(getRowId), [rows, getRowId]);
  usePublishListOrder(tableId, ids);

  // The header box ticks the rows loaded, never every row that matches: the bar says so.
  const selected = selectionNote({
    loaded: ids.length,
    total,
    ticked: selection ? ids.filter((id) => selection.selected.has(id)).length : 0,
  });
  const isFiltered = Boolean(search?.value) || filters.some((f) => f.value !== ALL);
  const hasMenu = rowActions.length > 0;
  const opens = (row: T) => rowOpens?.(row) ?? true;

  const emptyNode =
    isFiltered || !empty ? (
      <EmptyState
        action={
          isFiltered && onClearAll ? (
            <Button size="sm" variant="secondary" onPress={onClearAll}>
              {t("oversight.kit.table.clearFilters")}
            </Button>
          ) : undefined
        }
        title={
          search?.value
            ? t("oversight.kit.table.noMatchFor", { query: search.value })
            : isFiltered
              ? t("oversight.kit.table.noMatch")
              : t("oversight.kit.table.emptyTitle")
        }
        why={isFiltered ? (noMatchHint ?? t("oversight.kit.table.noMatchHint")) : undefined}
      />
    ) : (
      <EmptyState action={empty.action} title={empty.title} why={empty.description} />
    );

  let body: ReactNode;
  if (query.isError && !rows) {
    body = <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  } else if (!rows && query.isPaused) {
    // No network and nothing to show: say so, never a skeleton that does not end.
    body = <OfflineState onRetry={() => void query.refetch()} />;
  } else if (!rows) {
    body = <LoadingRows label={t("oversight.state.loading")} />;
  } else if (rows.length === 0) {
    body = emptyNode;
  } else if (desktop) {
    body = (
      <Table
        className={clsx(query.isFetching && "opacity-70 transition-opacity")}
        variant="secondary"
      >
        <Table.ScrollContainer>
          <Table.Content
            aria-label={ariaLabel}
            className="text-sm"
            selectedKeys={
              selection ? new Set(ids.filter((id) => selection.selected.has(id))) : undefined
            }
            selectionMode={selection ? "multiple" : "none"}
            sortDescriptor={sort}
            style={{ minWidth: boxWidth ? Math.min(minWidth, boxWidth) : minWidth }}
            onSelectionChange={
              selection
                ? (keys) => {
                    // Only this page's rows change: what was chosen on other pages stays chosen.
                    const next = new Set(selection.selected);
                    for (const id of ids) next.delete(id);
                    if (keys === "all") for (const id of ids) next.add(id);
                    else for (const k of keys) next.add(String(k));
                    selection.onChange(next);
                  }
                : undefined
            }
            onSortChange={
              onSortChange
                ? (d) => onSortChange({ column: String(d.column), direction: d.direction })
                : undefined
            }
          >
            <Table.Header>
              {selection ? (
                <Table.Column className="w-10" id="__select">
                  <Checkbox
                    aria-label={t("oversight.kit.table.selectLoaded")}
                    slot="selection"
                    variant="secondary"
                  >
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                    </Checkbox.Content>
                  </Checkbox>
                </Table.Column>
              ) : null}
              {visible.map((c) => (
                <Table.Column
                  key={c.id}
                  allowsSorting={Boolean(c.sortable && onSortChange)}
                  className={c.align === "end" ? "text-end" : "text-start"}
                  id={c.id}
                  isRowHeader={c === primary}
                  minWidth={c.minWidth}
                  style={c.minWidth ? { minWidth: c.minWidth } : undefined}
                >
                  {({ sortDirection }) => {
                    const words =
                      c.sortable && onSortChange ? (
                        <Table.SortableColumnHeader sortDirection={sortDirection}>
                          {c.header}
                        </Table.SortableColumnHeader>
                      ) : (
                        c.header
                      );
                    return c.help ? (
                      <span className="inline-flex items-center gap-1.5">
                        {words}
                        <InlineHelp label={c.header} {...c.help} />
                      </span>
                    ) : (
                      words
                    );
                  }}
                </Table.Column>
              ))}
              {hasMenu ? (
                <Table.Column className="w-12 text-end" id="__actions">
                  <span className="sr-only">{t("oversight.kit.table.actions")}</span>
                </Table.Column>
              ) : null}
            </Table.Header>
            <Table.Body>
              {rows.map((row) => {
                const id = getRowId(row);
                return (
                  <Table.Row
                    key={id}
                    className={onRowAction && opens(row) ? "table__row--action" : undefined}
                    id={id}
                    textValue={rowTitle(row)}
                    onAction={onRowAction && opens(row) ? () => onRowAction(row) : undefined}
                  >
                    {selection ? (
                      <Table.Cell>
                        {onRowAction && opens(row) ? (
                          // A row that opens its target keeps its box of its own: pressing the box
                          // chooses the row, pressing anywhere else opens it.
                          <Checkbox
                            aria-label={t("oversight.kit.table.select", { name: rowTitle(row) })}
                            isSelected={selection.selected.has(id)}
                            variant="secondary"
                            onChange={(on) => {
                              const next = new Set(selection.selected);
                              if (on) next.add(id);
                              else next.delete(id);
                              selection.onChange(next);
                            }}
                          >
                            <Checkbox.Content>
                              <Checkbox.Control>
                                <Checkbox.Indicator />
                              </Checkbox.Control>
                            </Checkbox.Content>
                          </Checkbox>
                        ) : (
                          <Checkbox
                            aria-label={t("oversight.kit.table.select", { name: rowTitle(row) })}
                            slot="selection"
                            variant="secondary"
                          >
                            <Checkbox.Content>
                              <Checkbox.Control>
                                <Checkbox.Indicator />
                              </Checkbox.Control>
                            </Checkbox.Content>
                          </Checkbox>
                        )}
                      </Table.Cell>
                    ) : null}
                    {visible.map((c) => (
                      <Table.Cell
                        key={c.id}
                        className={
                          c.align === "end"
                            ? "text-end whitespace-nowrap"
                            : c === primary
                              ? "font-medium"
                              : undefined
                        }
                      >
                        {c.cell(row)}
                      </Table.Cell>
                    ))}
                    {hasMenu ? (
                      <Table.Cell className="text-end">
                        <RowMenu actions={rowActions} row={row} title={rowTitle(row)} />
                      </Table.Cell>
                    ) : null}
                  </Table.Row>
                );
              })}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
    );
  } else {
    const fields = visible.filter((c) => c !== primary && c.card !== false);
    body = (
      <div className={clsx(query.isFetching && "opacity-70 transition-opacity")}>
        {onSortChange ? (
          <div className="flex justify-end px-4 pb-2">
            <SortMenu columns={declared} sort={sort} onSort={onSortChange} />
          </div>
        ) : null}
        <ul aria-label={ariaLabel} className="divide-y divide-separator border-t border-separator">
          {rows.map((row) => (
            <CardRow
              key={getRowId(row)}
              opens={Boolean(onRowAction) && opens(row)}
              title={rowTitle(row)}
              onOpen={() => onRowAction?.(row)}
            >
              <div className="flex items-start justify-between gap-2">
                {selection ? (
                  <Checkbox
                    aria-label={t("oversight.kit.table.select", { name: rowTitle(row) })}
                    className="mt-1 min-h-6 min-w-6"
                    isSelected={selection.selected.has(getRowId(row))}
                    variant="secondary"
                    onChange={(on) => {
                      const next = new Set(selection.selected);
                      if (on) next.add(getRowId(row));
                      else next.delete(getRowId(row));
                      selection.onChange(next);
                    }}
                  >
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                    </Checkbox.Content>
                  </Checkbox>
                ) : null}
                <div className="min-w-0 flex-1 font-medium" data-card-title>
                  {primary?.cell(row)}
                </div>
                {hasMenu ? <RowMenu actions={rowActions} row={row} title={rowTitle(row)} /> : null}
              </div>
              {fields.length ? (
                <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-2">
                  {fields.map((c) => (
                    <div key={c.id} className="contents">
                      <dt className="text-xs text-muted">{c.header}</dt>
                      <dd className="min-w-0">{c.cell(row)}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </CardRow>
          ))}
        </ul>
      </div>
    );
  }

  const showFoot = Boolean(rows && rows.length > 0);

  return (
    <Card className="min-w-0 gap-0 p-0" data-slot="resource-table">
      <div className="flex flex-wrap items-center gap-2 p-4" role="search">
        {search ? (
          <SearchField
            aria-label={search.label}
            className="w-full sm:w-72"
            value={search.value}
            variant="secondary"
            onChange={search.onChange}
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input className="text-base sm:text-sm" placeholder={search.label} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
        ) : null}
        {filters.length && onClearAll ? (
          <Filters filters={filters} onClearAll={onClearAll} />
        ) : null}
        <div className="ms-auto flex items-center gap-1">
          {desktop ? (
            <ColumnCustomizer
              columns={declared.map((c) => ({
                id: c.id,
                label: c.header,
                visible: c === primary || !hidden.has(c.id),
                locked: c === primary || c.hideable === false,
              }))}
              isCustomized={Boolean(mem.hidden)}
              onReset={() => remember({ hidden: undefined })}
              onToggle={(id) => {
                const next = new Set(hidden);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                remember({ hidden: [...next] });
              }}
            />
          ) : null}
        </div>
      </div>
      {query.isPaused && !query.isError && rows ? (
        <div className="px-4 pb-1">
          <StaleLine at={updatedAt ?? 0} kind="paused" onRefresh={() => void query.refetch()} />
        </div>
      ) : null}
      {query.isError && rows ? (
        <div
          className="flex flex-wrap items-center gap-2 px-4 pb-2 text-sm text-danger"
          role="alert"
        >
          {updatedAt
            ? t("oversight.kit.table.staleSince", { time: time(new Date(updatedAt).toISOString()) })
            : t("oversight.kit.table.staleData")}
          <Button size="sm" variant="secondary" onPress={() => void query.refetch()}>
            {t("oversight.state.error.retry")}
          </Button>
        </div>
      ) : null}
      {selection && selected.partial ? (
        <p className="px-4 pb-2 text-sm text-muted" role="status">
          {t("oversight.kit.table.loadedSelected", {
            loaded: n(ids.length),
            total: n(total ?? ids.length),
          })}
        </p>
      ) : null}
      <div ref={boxRef} aria-busy={query.isFetching || undefined}>
        {body}
      </div>
      {showFoot ? (
        paging ? (
          <LoadMoreFoot
            extra={<PageSizePicker paging={paging} />}
            paging={paging}
            showStale={false}
            summary={summary}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator px-4 py-3">
            <p className="text-sm text-muted tabular-nums">
              {summary ??
                t("oversight.kit.table.showing", {
                  shown: n(rows?.length ?? 0),
                  total: n(total ?? rows?.length ?? 0),
                })}
            </p>
          </div>
        )
      ) : null}
    </Card>
  );
}
