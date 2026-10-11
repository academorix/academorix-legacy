import { useLoadRecordRefs, useRecordByDisplayId } from "@academorix/api/react";
import { parseDisplayId } from "@academorix/domain";

import { notify } from "@/components/platform/notify";
import { DisplayId } from "@/components/platform/records/display-id";
import { useT } from "@/lib/i18n";
import {
  ArrowDownToLine,
  Ellipsis,
  Funnel,
  LayoutColumns3,
  LayoutRows3,
  Bars,
} from "@gravity-ui/icons";
import {
  Button,
  Card,
  Checkbox,
  Description,
  Dropdown,
  Header,
  Label,
  Pagination,
  Skeleton,
} from "@heroui/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { clsx } from "clsx";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";

import { ALL, FilterSelect, SearchFilter, useDebounced } from "../filters";
import { availableIn } from "../nav";
import { EmptyState as PlatformEmptyState } from "@/components/platform/empty-state";
import { type PictogramName } from "../pictogram";
import { type SpotName } from "../spot-illustration";
import { OverlaySheet, ResourceDrawer } from "../drawer";
import { ErrorNote } from "../ui";
import { BulkActionBar } from "./bulk-action-bar";
import { ConfirmDialog } from "./confirm-dialog";
import { downloadCsv, toCsv, withDisplayIdColumn } from "./csv";
import type { BulkAction, ConfirmSpec, ResourceColumn, ResourceFilter, RowAction } from "./types";
import type { Resource } from "./use-resource";
import { useIsDesktopTable, useMediaQuery } from "./use-media-query";

type Direction = "ascending" | "descending";
type Cell = string | number | null | undefined;

export interface ResourceTableProps<T extends object> {
  resource: Resource<T, never> | Resource<T>;
  columns: readonly ResourceColumn<T>[];
  getRowId: (row: T) => string;
  /** Accessible name of the grid, e.g. "Athletes". */
  ariaLabel: string;
  searchPlaceholder?: string;
  /** Text a row is searched by; defaults to every column's `value`. `false` hides search. */
  search?: false | ((row: T) => string);
  filters?: readonly ResourceFilter<T>[];
  rowActions?: readonly RowAction<T>[];
  /** Row press (desktop row action, card press on mobile) — usually opens ResourceDetail. */
  onView?: (row: T) => void;
  bulkActions?: readonly BulkAction<T>[];
  /** Shown when the resource has no rows at all (not merely no matches). */
  empty?: {
    title: string;
    description?: ReactNode;
    pictogram?: PictogramName;
    /** A brand spot illustration instead of the pictogram (payments, schedule, first run…). */
    illustration?: SpotName;
    action?: ReactNode;
  };
  csvFilename: string;
  initialSort?: { column: string; direction: Direction };
  pageSize?: number;
  selectable?: boolean;
  /**
   * The record's public id when rows are records with a display id (ATH-000123): adds an ID
   * column with Copy ID, finds a row by its display id typed into search, and exports the ID
   * column (the athlete import reads it back).
   */
  displayId?: (row: T) => string | null;
}

const compare = (a: Cell, b: Cell) => {
  if (a === b) return 0;
  if (a === null || a === undefined || a === "") return 1;
  if (b === null || b === undefined || b === "") return -1;
  return typeof a === "number" && typeof b === "number"
    ? a - b
    : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
};

/**
 * The console's list view: HeroUI Pro DataGrid on md+ and a stacked card list
 * below it. Search, column filters, sort, column visibility, density, selection
 * (row + all), pagination, sticky header, empty / loading / error states, a row
 * actions menu, CSV export of the current view (client-side), and the bulk bar.
 */

/**
 * A plain text/number cell is isolated with its own direction (`<bdi>`): "2 planned",
 * "06:00–22:00" or a Latin name keep their order inside the Arabic table, while the cell's
 * alignment still follows the page. Rich cells (chips, stacks) manage their own content.
 */
function bidi(node: ReactNode): ReactNode {
  return typeof node === "string" || typeof node === "number" ? <bdi>{node}</bdi> : node;
}

export function ResourceTable<T extends object>({
  resource,
  columns: baseColumns,
  getRowId,
  ariaLabel,
  searchPlaceholder,
  search,
  filters = [],
  rowActions = [],
  onView,
  bulkActions = [],
  empty,
  csvFilename,
  initialSort,
  pageSize = 25,
  selectable = true,
  displayId,
}: ResourceTableProps<T>) {
  const t = useT();
  const desktop = useIsDesktopTable();
  const phone = useMediaQuery("(max-width: 639px)");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { query, rows } = resource;
  const loadRefs = useLoadRecordRefs();

  // The ID column sits right after the primary one.
  const columns = useMemo<readonly ResourceColumn<T>[]>(() => {
    if (!displayId) return baseColumns;
    const idColumn: ResourceColumn<T> = {
      id: "__displayId",
      header: t("console.records.idColumn"),
      cell: (row) => {
        const publicId = displayId(row);
        return publicId ? <DisplayId publicId={publicId} /> : "—";
      },
      card: "field",
      csv: false,
      minWidth: 180,
    };
    const at = baseColumns.findIndex((c) => c.isPrimary) + 1;
    return [...baseColumns.slice(0, at), idColumn, ...baseColumns.slice(at)];
  }, [baseColumns, displayId, t]);

  const [text, setText] = useState("");
  const q = useDebounced(text.trim().toLowerCase(), 150);
  // A display id typed into search finds its record, wherever the text columns don't.
  const typedRef = useRecordByDisplayId(displayId && parseDisplayId(q) ? q : null);
  const refHit = typedRef.data?.publicId ?? null;
  const [local, setLocal] = useState<Record<string, string>>({});
  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(1);
  const [hidden, setHidden] = useState<Set<string>>(
    () => new Set(columns.filter((c) => c.defaultHidden).map((c) => c.id)),
  );
  const [compact, setCompact] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<{ spec: ConfirmSpec; run: () => unknown } | null>(null);

  const primary = columns.find((c) => c.isPrimary) ?? columns[0]!;
  const titleOf = (row: T) => String(primary.value?.(row) ?? "");

  const filterValue = (f: ResourceFilter<T>) => f.value ?? local[f.id] ?? ALL;
  const activeFilters = filters.filter((f) => filterValue(f) !== ALL);

  // filter → search → sort
  const view = useMemo(() => {
    let list = [...(rows ?? [])];
    for (const f of filters) {
      const v = f.value ?? local[f.id] ?? ALL;
      if (v !== ALL && f.match) list = list.filter((r) => f.match!(r, v));
    }
    if (q && search !== false) {
      const hay = (r: T) =>
        (search ? search(r) : columns.map((c) => c.value?.(r) ?? "").join(" ")).toLowerCase();
      list = list.filter((r) => hay(r).includes(q) || (!!refHit && displayId?.(r) === refHit));
    }
    const col = sort && columns.find((c) => c.id === sort.column);
    if (sort && col?.value) {
      const get = col.value;
      list.sort((a, b) => {
        const c = compare(get(a), get(b));
        return sort.direction === "descending" ? -c : c;
      });
    }
    return list;
  }, [rows, filters, local, q, search, columns, sort, refHit, displayId]);

  const pages = Math.max(1, Math.ceil(view.length / pageSize));
  const current = Math.min(page, pages);
  const pageRows = view.slice((current - 1) * pageSize, current * pageSize);
  const pageIds = pageRows.map(getRowId);

  // A new query, filter or search starts from page 1.
  useEffect(() => setPage(1), [q, local, filters.map((f) => f.value).join("|")]);

  // Drop selections that no longer exist in the data.
  const selectedRows = useMemo(
    () => (rows ?? []).filter((r) => selected.has(getRowId(r))),
    [rows, selected, getRowId],
  );

  const visible = columns.filter((c) => !hidden.has(c.id));
  const hasRowMenu = rowActions.length > 0;

  const exportRows = async (list: readonly T[], suffix = "") => {
    let cols: readonly ResourceColumn<T>[] = visible;
    if (displayId) {
      try {
        const refs = await loadRefs(list.flatMap((r) => displayId(r) ?? []));
        cols = withDisplayIdColumn(visible, refs, displayId);
      } catch (e) {
        // The file still downloads, without the ID column; the toast says why.
        notify.apiError(e);
      }
    }
    downloadCsv(`${csvFilename}${suffix}`, toCsv(cols, list));
  };

  const perform = (spec: ConfirmSpec | undefined, run: () => unknown) =>
    spec ? setConfirm({ spec, run }) : void run();

  const clearAll = () => {
    setText("");
    setLocal({});
    for (const f of filters) if (f.onChange) f.onChange(ALL);
  };

  const emptyNode: ReactNode =
    rows && rows.length === 0 && activeFilters.length === 0 && !q ? (
      <PlatformEmptyState
        action={empty?.action}
        illustration={empty?.illustration}
        pictogram={empty?.pictogram}
        title={empty?.title ?? t("console.table.emptyTitle", { plural: resource.plural })}
        why={empty?.description}
      />
    ) : (
      <PlatformEmptyState
        action={
          <Button size="sm" variant="secondary" onPress={clearAll}>
            {t("console.table.clearFilters")}
          </Button>
        }
        title={t("console.table.noMatch", { plural: resource.plural })}
        why={t("console.table.noMatchHint")}
      />
    );

  // --- states ---------------------------------------------------------------------
  let body: ReactNode;
  if (query.isError && !rows) {
    body = <ErrorNote error={query.error} onRetry={() => void query.refetch()} />;
  } else if (!rows) {
    body = <LoadingRows desktop={desktop} />;
  } else if (!desktop && view.length === 0) {
    body = emptyNode;
  } else if (desktop) {
    const grid: DataGridColumn<T>[] = visible.map((c) => ({
      id: c.id,
      header: c.header,
      isRowHeader: c === primary,
      allowsSorting: Boolean(c.sortable && c.value),
      align: c.align,
      width: c.width,
      minWidth: c.minWidth,
      cellClassName: c.align === "end" ? "type-data" : undefined,
      cell: (row) => bidi(c.cell ? c.cell(row) : (c.value?.(row) ?? "—")),
    }));
    if (hasRowMenu)
      grid.push({
        id: "__actions",
        header: <span className="sr-only">Actions</span>,
        width: 56,
        minWidth: 56,
        align: "end",
        cell: (row) => (
          <RowMenu actions={rowActions} row={row} title={titleOf(row)} onRun={perform} />
        ),
      });
    body = (
      <DataGrid<T>
        aria-label={`${ariaLabel}${onView ? " — press a row for details" : ""}`}
        className={clsx(
          compact && "[&_td]:py-1.5 [&_th]:py-1.5",
          query.isFetching && "opacity-70 transition-opacity",
        )}
        columns={grid}
        contentClassName="min-w-[720px] [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-[2]"
        data={pageRows}
        footer={
          <Footer
            current={current}
            pageSize={pageSize}
            pages={pages}
            total={view.length}
            onPage={setPage}
          />
        }
        footerClassName="justify-between gap-3 flex-wrap"
        getRowId={getRowId}
        scrollContainerClassName="max-h-[min(70vh,760px)] overflow-auto"
        selectedKeys={new Set(pageIds.filter((id) => selected.has(id)))}
        selectionMode={selectable ? "multiple" : "none"}
        showSelectionCheckboxes={selectable}
        sortDescriptor={sort}
        variant="secondary"
        renderEmptyState={() => emptyNode}
        onRowAction={
          onView
            ? (key) => {
                const row = pageRows.find((r) => getRowId(r) === String(key));
                if (row) onView(row);
              }
            : undefined
        }
        onSelectionChange={(keys) => {
          const next = new Set(selected);
          for (const id of pageIds) next.delete(id);
          if (keys === "all") for (const id of pageIds) next.add(id);
          else for (const k of keys) next.add(String(k));
          setSelected(next);
        }}
        onSortChange={(d) => setSort({ column: String(d.column), direction: d.direction })}
      />
    );
  } else {
    body = (
      <div>
        {selectable ? (
          <div className="flex items-center justify-between gap-3 px-4 py-2">
            <Checkbox
              variant="secondary"
              isIndeterminate={
                pageIds.some((id) => selected.has(id)) && !pageIds.every((id) => selected.has(id))
              }
              isSelected={pageIds.length > 0 && pageIds.every((id) => selected.has(id))}
              onChange={(on) => {
                const next = new Set(selected);
                for (const id of pageIds) {
                  if (on) next.add(id);
                  else next.delete(id);
                }
                setSelected(next);
              }}
            >
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="text-sm">Select page</span>
              </Checkbox.Content>
            </Checkbox>
            <SortMenu columns={columns} sort={sort} onSort={setSort} />
          </div>
        ) : null}
        <ul aria-label={ariaLabel} className="divide-y divide-separator border-t border-separator">
          {pageRows.map((row) => {
            const id = getRowId(row);
            return (
              <CardRow
                key={id}
                actions={rowActions}
                columns={visible}
                isSelected={selected.has(id)}
                primary={primary}
                row={row}
                selectable={selectable}
                title={titleOf(row)}
                onRun={perform}
                onSelect={(on) => {
                  const next = new Set(selected);
                  if (on) next.add(id);
                  else next.delete(id);
                  setSelected(next);
                }}
                onView={onView}
              />
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator px-4 py-3">
          <Footer
            current={current}
            pageSize={pageSize}
            pages={pages}
            total={view.length}
            onPage={setPage}
          />
        </div>
      </div>
    );
  }

  return (
    <Card className={clsx("min-w-0 gap-0 p-0", selected.size > 0 && "mb-24")}>
      <div className="flex flex-wrap items-end gap-3 p-4" role="search">
        {search !== false ? (
          <SearchFilter
            label="Search"
            placeholder={searchPlaceholder ?? `Search ${resource.plural}`}
            value={text}
            onChange={setText}
          />
        ) : null}
        {filters.length && phone ? (
          // Phones: the filters live in a bottom sheet behind one button.
          <>
            <Button size="sm" variant="secondary" onPress={() => setFiltersOpen(true)}>
              <Funnel aria-hidden className="size-4" />
              {t("console.table.filters")}
              {activeFilters.length ? ` (${activeFilters.length})` : ""}
            </Button>
            <OverlaySheet
              ariaLabel={t("console.table.filters")}
              isOpen={filtersOpen}
              size="sm"
              onOpenChange={setFiltersOpen}
            >
              <ResourceDrawer
                hideCancel
                primary={{ label: t("console.prefs.done"), onPress: () => setFiltersOpen(false) }}
                title={t("console.table.filters")}
              >
                <div className="flex flex-col gap-4">
                  {filters.map((f) => (
                    <FilterSelect
                      key={f.id}
                      allLabel={f.allLabel}
                      className="w-full min-w-0 sm:w-52"
                      label={f.label}
                      options={f.options}
                      value={filterValue(f)}
                      onChange={(v) =>
                        f.onChange ? f.onChange(v) : setLocal((s) => ({ ...s, [f.id]: v }))
                      }
                    />
                  ))}
                </div>
              </ResourceDrawer>
            </OverlaySheet>
          </>
        ) : filters.length ? (
          <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto sm:flex-wrap">
            {filters.map((f) => (
              <FilterSelect
                key={f.id}
                allLabel={f.allLabel}
                className="w-full min-w-0 sm:w-52"
                label={f.label}
                options={f.options}
                value={filterValue(f)}
                onChange={(v) =>
                  f.onChange ? f.onChange(v) : setLocal((s) => ({ ...s, [f.id]: v }))
                }
              />
            ))}
          </div>
        ) : null}
        <div className="ms-auto flex items-center gap-1">
          {desktop ? (
            <>
              <ColumnsMenu columns={columns} hidden={hidden} onChange={setHidden} />
              <Button
                isIconOnly
                aria-label={compact ? "Comfortable rows" : "Compact rows"}
                aria-pressed={compact}
                size="sm"
                variant="ghost"
                onPress={() => setCompact((c) => !c)}
              >
                {compact ? (
                  <Bars aria-hidden className="size-4" />
                ) : (
                  <LayoutRows3 aria-hidden className="size-4" />
                )}
              </Button>
            </>
          ) : null}
          <Button
            isDisabled={view.length === 0}
            size="sm"
            variant="ghost"
            onPress={() => void exportRows(view)}
          >
            <ArrowDownToLine aria-hidden className="size-4" />
            Export CSV
          </Button>
        </div>
      </div>
      {query.isError && rows ? (
        <div
          className="type-small flex flex-wrap items-center gap-2 px-4 pb-2 text-danger"
          role="alert"
        >
          {t("console.table.staleData")}
          <Button size="sm" variant="secondary" onPress={() => void query.refetch()}>
            {t("console.state.retry")}
          </Button>
        </div>
      ) : null}
      <div aria-busy={query.isFetching || undefined}>{body}</div>

      {selectable ? (
        <BulkActionBar
          actions={bulkActions}
          noun={resource.noun}
          plural={resource.plural}
          rows={selectedRows}
          total={view.length}
          onClear={() => setSelected(new Set())}
          onExport={() => void exportRows(selectedRows, "-selected")}
          onSelectAll={() => setSelected(new Set(view.map(getRowId)))}
        />
      ) : null}

      <ConfirmDialog
        isOpen={confirm !== null}
        spec={confirm?.spec ?? null}
        onConfirm={async () => {
          await confirm?.run();
        }}
        onOpenChange={(open) => !open && setConfirm(null)}
      />
    </Card>
  );
}

// --- pieces -----------------------------------------------------------------------

function Footer({
  current,
  pages,
  total,
  pageSize,
  onPage,
}: {
  current: number;
  pages: number;
  total: number;
  pageSize: number;
  onPage: (p: number) => void;
}) {
  const from = total === 0 ? 0 : (current - 1) * pageSize + 1;
  const to = Math.min(current * pageSize, total);
  // Compact window: first, current ±1, last.
  const nums = [...new Set([1, current - 1, current, current + 1, pages])]
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  return (
    <Pagination className="w-full flex-wrap justify-between gap-2" size="sm">
      <Pagination.Summary className="type-small text-muted tabular-nums">
        {total === 0 ? "No records" : `${from}–${to} of ${total}`}
      </Pagination.Summary>
      {pages > 1 ? (
        <Pagination.Content>
          <Pagination.Item>
            <Pagination.Previous
              aria-label="Previous page"
              isDisabled={current === 1}
              onPress={() => onPage(current - 1)}
            >
              <Pagination.PreviousIcon />
            </Pagination.Previous>
          </Pagination.Item>
          {nums.map((n, i) => (
            <Fragment key={n}>
              {i > 0 && n - nums[i - 1]! > 1 ? (
                <Pagination.Item>
                  <Pagination.Ellipsis />
                </Pagination.Item>
              ) : null}
              <Pagination.Item>
                <Pagination.Link
                  aria-label={`Page ${n}`}
                  isActive={n === current}
                  onPress={() => onPage(n)}
                >
                  {n}
                </Pagination.Link>
              </Pagination.Item>
            </Fragment>
          ))}
          <Pagination.Item>
            <Pagination.Next
              aria-label="Next page"
              isDisabled={current === pages}
              onPress={() => onPage(current + 1)}
            >
              <Pagination.NextIcon />
            </Pagination.Next>
          </Pagination.Item>
        </Pagination.Content>
      ) : null}
    </Pagination>
  );
}

function ColumnsMenu<T>({
  columns,
  hidden,
  onChange,
}: {
  columns: readonly ResourceColumn<T>[];
  hidden: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const t = useT();
  const hideable = columns.filter((c) => !c.isPrimary && c.hideable !== false);
  if (hideable.length === 0) return null;
  const shown = new Set(hideable.filter((c) => !hidden.has(c.id)).map((c) => c.id));
  const apply = (keys: Set<string>) =>
    onChange(new Set(hideable.filter((c) => !keys.has(c.id)).map((c) => c.id)));
  const button = (
    <Button isIconOnly aria-label={t("console.table.columnsToggle")} size="sm" variant="ghost">
      <LayoutColumns3 aria-hidden className="size-4" />
    </Button>
  );
  return (
    <Dropdown>
      {button}
      <Dropdown.Popover className="min-w-[220px]" placement="bottom end">
        <Dropdown.Menu
          aria-label={t("console.table.columnsVisible")}
          selectedKeys={shown}
          selectionMode="multiple"
          onSelectionChange={(keys) =>
            apply(keys === "all" ? new Set(hideable.map((c) => c.id)) : (keys as Set<string>))
          }
        >
          <Dropdown.Section>
            <Header>{t("console.table.columns")}</Header>
            {hideable.map((c) => (
              <Dropdown.Item key={c.id} id={c.id} textValue={c.header}>
                <Dropdown.ItemIndicator />
                <Label>{c.header}</Label>
              </Dropdown.Item>
            ))}
          </Dropdown.Section>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** Sorting for the card view, where there are no column headers to press. */
function SortMenu<T>({
  columns,
  sort,
  onSort,
}: {
  columns: readonly ResourceColumn<T>[];
  sort?: { column: string; direction: Direction };
  onSort: (s: { column: string; direction: Direction }) => void;
}) {
  const sortable = columns.filter((c) => c.sortable && c.value);
  if (!sortable.length) return null;
  const label = sortable.find((c) => c.id === sort?.column)?.header;
  return (
    <Dropdown>
      <Button size="sm" variant="ghost">
        Sort{label ? `: ${label}` : ""}
        {sort ? (sort.direction === "ascending" ? " ↑" : " ↓") : ""}
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label="Sort by"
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
                  {sort.direction === "ascending" ? "Ascending" : "Descending"}
                </Description>
              ) : null}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

function RowMenu<T>({
  row,
  title,
  actions,
  onRun,
}: {
  row: T;
  title: string;
  actions: readonly RowAction<T>[];
  onRun: (spec: ConfirmSpec | undefined, run: () => unknown) => void;
}) {
  const gated = actions.filter((a) => !a.onAction).map((a) => a.id);
  return (
    <Dropdown>
      <Button isIconOnly aria-label={`Actions for ${title}`} size="sm" variant="ghost">
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="min-w-[220px]" placement="bottom end">
        <Dropdown.Menu
          aria-label={`Actions for ${title}`}
          disabledKeys={gated}
          onAction={(key) => {
            const a = actions.find((x) => x.id === key);
            if (a?.onAction) onRun(a.confirm?.(row), () => a.onAction!(row));
          }}
        >
          {actions.map((a) => (
            <Dropdown.Item
              key={a.id}
              id={a.id}
              textValue={a.label}
              variant={a.tone === "danger" ? "danger" : undefined}
            >
              {a.icon ? <span className="flex size-4 shrink-0 items-center">{a.icon}</span> : null}
              <div className="flex flex-col">
                <Label>{a.label}</Label>
                {!a.onAction && a.availableIn ? (
                  <Description>{availableIn(a.availableIn)}</Description>
                ) : null}
              </div>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

function CardRow<T>({
  row,
  title,
  primary,
  columns,
  actions,
  selectable,
  isSelected,
  onSelect,
  onView,
  onRun,
}: {
  row: T;
  title: string;
  primary: ResourceColumn<T>;
  columns: readonly ResourceColumn<T>[];
  actions: readonly RowAction<T>[];
  selectable: boolean;
  isSelected: boolean;
  onSelect: (on: boolean) => void;
  onView?: (row: T) => void;
  onRun: (spec: ConfirmSpec | undefined, run: () => unknown) => void;
}) {
  const render = (c: ResourceColumn<T>) => bidi(c.cell ? c.cell(row) : (c.value?.(row) ?? "—"));
  const subtitle = columns.filter((c) => c.card === "subtitle");
  const status = columns.find((c) => c.card === "status");
  const fields = columns.filter((c) => c.card === "field").slice(0, 3);
  const content = (
    <>
      <span className="block min-w-0 font-semibold">{render(primary)}</span>
      {subtitle.map((c) => (
        <span key={c.id} className="type-small mt-0.5 block text-muted">
          {render(c)}
        </span>
      ))}
      {fields.length ? (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">
          {fields.map((c) => (
            <div key={c.id} className="min-w-0">
              <dt className="type-label text-muted">{c.header}</dt>
              <dd className={clsx("text-sm", c.align === "end" && "type-data")}>{render(c)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  );
  return (
    <li className={clsx("flex items-start gap-3 px-4 py-3", isSelected && "bg-surface-secondary")}>
      {selectable ? (
        <Checkbox
          aria-label={`Select ${title}`}
          variant="secondary"
          className="mt-0.5 min-h-6 min-w-6"
          isSelected={isSelected}
          onChange={onSelect}
        >
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
          </Checkbox.Content>
        </Checkbox>
      ) : null}
      {onView ? (
        <button
          className="min-w-0 flex-1 rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-focus"
          type="button"
          onClick={() => onView(row)}
        >
          {content}
        </button>
      ) : (
        <div className="min-w-0 flex-1">{content}</div>
      )}
      <div className="flex shrink-0 flex-col items-end gap-2">
        {status ? render(status) : null}
        {actions.length ? (
          <RowMenu actions={actions} row={row} title={title} onRun={onRun} />
        ) : null}
      </div>
    </li>
  );
}

function LoadingRows({ desktop }: { desktop: boolean }) {
  const t = useT();
  return (
    <div
      aria-busy="true"
      aria-label={t("console.state.loading")}
      className="space-y-3 px-4 pb-4"
      role="status"
    >
      {Array.from({ length: desktop ? 8 : 5 }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-5 shrink-0 rounded-sm" />
          <Skeleton className="h-3 flex-1 rounded-sm" />
          <Skeleton className="h-3 w-24 rounded-sm" />
        </div>
      ))}
    </div>
  );
}
