import { useLoadRecordRefs, useRecordByDisplayId } from "@academorix/api/react";
import { parseDisplayId } from "@academorix/domain";

import { guideAttrs } from "@/components/platform/guide-anchor";
import { notify } from "@/components/platform/notify";
import { useRegisterUiActions } from "@/components/platform/ui-tools/runner";
import { listOnPath } from "@/components/platform/ui-tools/runner-model";
import { DisplayId } from "@/components/platform/records/display-id";
import { useT } from "@/lib/i18n";
import { ArrowDownToLine, Ellipsis, Funnel, LayoutRows3, Bars } from "@gravity-ui/icons";
import {
  Button,
  Card,
  Checkbox,
  Description,
  Dropdown,
  Label,
  Pagination,
  Separator,
  Skeleton,
} from "@heroui/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { clsx } from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import React from "react";
import { useLocation, useNavigate } from "react-router";

import { ColumnCustomizer, ContextMenu, type ContextMenuSpec } from "@/components/platform";
import { usePageCommands } from "@/components/platform/command-center/registry";
import type { Command } from "@/components/platform/command-center/registry";
import { filterCommandSpecs } from "@/components/platform/command-center/filter-commands";
import { SHORTCUTS, isTypingTarget } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";

import { ALL, FilterSelect, SearchFilter, useDebounced } from "../filters";
import { EnumCombobox } from "../pickers";
import { EmptyState as PlatformEmptyState } from "@/components/platform/empty-state";
import { type PictogramName } from "../pictogram";
import { type SpotName } from "../spot-illustration";
import { OverlaySheet, ResourceDrawer, usePublishListOrder } from "../drawer";
import { ErrorNote } from "../ui";
import { PageAction } from "../layout/shell-layout";
import { BulkActionBar } from "./bulk-action-bar";
import { FilterBar } from "./filter-bar";
import { ShortcutButton } from "./shortcut-button";
import { claimUrl, readUrlState, releaseUrl, writeUrlState } from "./url-state";
import { ConfirmDialog } from "./confirm-dialog";
import { downloadCsv, toCsv, withDisplayIdColumn } from "./csv";
import type { BulkAction, ConfirmSpec, ResourceColumn, ResourceFilter, RowAction } from "./types";
import { visibleRowActions } from "./row-actions-visibility";
import type { Resource } from "./use-resource";
import { shouldVirtualize, ROW_HEIGHT } from "./virtualize";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  deleteView,
  orderColumns,
  pageRange,
  pageWindow,
  readMemory,
  reorderColumn,
  sameState,
  saveView,
  viewFromState,
  writeMemory,
  type PageSize,
  type TableMemory,
  type TableViewState,
} from "./table-memory";
import { useIsDesktopTable, useMediaQuery } from "./use-media-query";
import { SavedViewsMenu, type ViewOption } from "./saved-views-menu";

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
  /** Key of the saved layout (page size, columns). Defaults to `csvFilename`; set it when two tables share a file name. */
  tableId?: string;
  initialSort?: { column: string; direction: Direction };
  /** The first page size, before the person picks one (10, 20, 50 or 100; default 20). */
  pageSize?: number;
  selectable?: boolean;
  /**
   * The record's public id when rows are records with a display id (ATH-000123): adds an ID
   * column with Copy ID, finds a row by its display id typed into search, and exports the ID
   * column (the athlete import reads it back).
   */
  displayId?: (row: T) => string | null;
  /** Guide anchor on the first row (plan ai-full-scope §15): guides point at "a row" by it. */
  rowGuideId?: string;
  /** Guide anchor on the filter control. */
  filtersGuideId?: string;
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
  columns: declared,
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
  tableId = csvFilename,
  initialSort,
  pageSize: initialPageSize = DEFAULT_PAGE_SIZE,
  selectable = true,
  displayId,
  rowGuideId,
  filtersGuideId,
}: ResourceTableProps<T>) {
  const t = useT();
  const desktop = useIsDesktopTable();
  const phone = useMediaQuery("(max-width: 639px)");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { query, rows } = resource;
  const loadRefs = useLoadRecordRefs();

  // The ID column sits right after the primary one.
  const withId = useMemo<readonly ResourceColumn<T>[]>(() => {
    // Nothing to show when no row carries an id: the column would be a wall of "—" (launch feedback #42).
    if (!displayId || !rows?.some((r) => displayId(r))) return declared;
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
    const at = declared.findIndex((c) => c.isPrimary) + 1;
    return [...declared.slice(0, at), idColumn, ...declared.slice(at)];
  }, [declared, displayId, rows, t]);

  // Per person, per table: rows per page, column visibility / order / names (table-memory).
  const [mem, setMem] = useState<TableMemory>(() => readMemory(tableId));
  const remember = (patch: Partial<TableMemory>) =>
    setMem((m) => {
      const next = { ...m, ...patch };
      writeMemory(tableId, next);
      return next;
    });
  const pageSize =
    mem.pageSize ??
    PAGE_SIZES.find((n) => n >= initialPageSize) ??
    PAGE_SIZES[PAGE_SIZES.length - 1]!;
  const columns = useMemo(
    () =>
      orderColumns(withId, mem.order).map((c) =>
        mem.names?.[c.id] ? { ...c, header: mem.names[c.id]! } : c,
      ),
    [withId, mem.order, mem.names],
  );

  const [text, setText] = useState("");
  const q = useDebounced(text.trim().toLowerCase(), 150);
  // A display id typed into search finds its record, wherever the text columns don't.
  const typedRef = useRecordByDisplayId(displayId && parseDisplayId(q) ? q : null);
  const refHit = typedRef.data?.publicId ?? null;
  const [local, setLocal] = useState<Record<string, string>>({});
  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(1);
  const hidden = useMemo(
    () => new Set(mem.hidden ?? columns.filter((c) => c.defaultHidden).map((c) => c.id)),
    [mem.hidden, columns],
  );
  const [compact, setCompact] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<{ spec: ConfirmSpec; run: () => unknown } | null>(null);

  const primary = columns.find((c) => c.isPrimary) ?? columns[0]!;
  const titleOf = useCallback((row: T) => String(primary.value?.(row) ?? ""), [primary]);

  const filterValue = (f: ResourceFilter<T>) => f.value ?? local[f.id] ?? ALL;
  const activeFilters = filters.filter((f) => filterValue(f) !== ALL);
  const setFilter = (f: ResourceFilter<T>, v: string) =>
    f.onChange ? f.onChange(v) : setLocal((s) => ({ ...s, [f.id]: v }));
  const [pickerOpen, setPickerOpen] = useState(false);

  // Saved views: build default state (all filters at ALL, empty search, initial sort, default hidden)
  const defaultHidden = columns.filter((c) => c.defaultHidden).map((c) => c.id);
  const defaultState: TableViewState = useMemo(
    () => ({
      filters: Object.fromEntries(filters.map((f) => [f.id, ALL])),
      search: "",
      sort: initialSort,
      hidden: defaultHidden,
    }),
    [filters, initialSort, defaultHidden],
  );

  // Current state from filter values, text, sort, hidden
  const currentState = (): TableViewState => ({
    filters: Object.fromEntries(filters.map((f) => [f.id, filterValue(f)])),
    search: text.trim(),
    sort,
    hidden: [...hidden],
  });

  // Build view options: built-in "All" + personal views from memory
  const viewOptions: ViewOption[] = useMemo(
    () => [
      {
        id: "__all",
        label: t("console.table.viewsAll", { plural: resource.plural }),
        group: "builtIn",
      },
      ...(mem.views ?? []).map((v) => ({
        id: v.id,
        label: v.label,
        group: "personal" as const,
        deletable: true,
      })),
    ],
    [t, resource.plural, mem.views],
  );

  // Determine active view: "__all" if current state matches default, first personal view that matches, or null
  const activeViewId: string | null = useMemo(() => {
    const curr = currentState();
    if (sameState(curr, defaultState, ALL)) return "__all";
    const personalMatch = (mem.views ?? []).find((v) => sameState(curr, v, ALL));
    return personalMatch?.id ?? null;
  }, [defaultState, mem.views, filters, local, text, sort, hidden]);

  const canSaveView = activeViewId === null;

  // Apply a view: set each filter value, search, sort, and hidden
  const applyView = (viewId: string) => {
    if (viewId === "__all") {
      // Apply default state
      for (const f of filters) {
        if (f.onChange) f.onChange(ALL);
        else setLocal((s) => ({ ...s, [f.id]: ALL }));
      }
      setText("");
      setSort(initialSort);
      remember({ hidden: defaultHidden });
    } else {
      const v = (mem.views ?? []).find((x) => x.id === viewId);
      if (!v) return;
      for (const f of filters) {
        const val = v.filters[f.id] ?? ALL;
        if (f.onChange) f.onChange(val);
        else setLocal((s) => ({ ...s, [f.id]: val }));
      }
      setText(v.search ?? "");
      setSort(v.sort);
      remember({ hidden: v.hidden });
    }
  };

  // Save current state as a new view
  const saveCurrentView = (name: string) => {
    const state = currentState();
    const view = viewFromState(name, state);
    remember({ views: saveView(mem.views ?? [], view) });
    notify.success(t("console.table.viewSaved", { name }));
  };

  // Delete a personal view
  const deletePersonalView = (id: string) => {
    const view = (mem.views ?? []).find((v) => v.id === id);
    remember({ views: deleteView(mem.views ?? [], id) });
    if (view) notify.info(t("console.table.viewDeleted", { name: view.label }));
  };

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

  // A record drawer opened from this table steps through the same rows, in this order (T18).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- getRowId is a pure accessor
  const viewIds = useMemo(() => view.map(getRowId), [view]);
  usePublishListOrder(tableId, viewIds);

  const pages = Math.max(1, Math.ceil(view.length / pageSize));
  const current = Math.min(page, pages);
  const pageRows = view.slice((current - 1) * pageSize, current * pageSize);
  const firstRowId = pageRows[0] ? getRowId(pageRows[0]) : null;
  const pageIds = pageRows.map(getRowId);

  // A new query, filter or search starts from page 1.
  useEffect(() => setPage(1), [q, local, filters.map((f) => f.value).join("|")]);

  // --- the view in the URL (#44 / #55): shareable, and Back undoes a filter -------------------
  // The first table on a page owns ?q / f.<id> / sort / page. A drawer route over the list
  // (another pathname) leaves the table alone; coming back puts the table's state back.
  const location = useLocation();
  const navigate = useNavigate();
  const [urlToken] = useState(() => Symbol(tableId));
  const [ownsUrl, setOwnsUrl] = useState(false);
  useEffect(() => {
    setOwnsUrl(claimUrl(urlToken));
    return () => releaseUrl(urlToken);
  }, [urlToken]);
  // ADR 0037: on a list the AI may filter or search (UI_LISTS), this table registers those actions
  // while it owns the address bar (the runner sets them there, so Back undoes it).
  useRegisterUiActions(
    ownsUrl && listOnPath(location.pathname)
      ? search === false
        ? ["set_filter"]
        : ["set_filter", "set_search"]
      : null,
  );
  const home = useRef<string | null>(null);
  const lastPath = useRef<string | null>(null);
  const written = useRef<string | null>(null);
  const restoring = useRef(false);
  const [hydrated, setHydrated] = useState(false);
  const filterIds = filters.map((f) => f.id);
  const applyUrl = (params: URLSearchParams, first: boolean) => {
    const u = readUrlState(params, filterIds);
    if (!first || u.search) setText(u.search);
    for (const f of filters) {
      const v = u.filters[f.id];
      if (v || !first) setFilter(f, v ?? ALL);
    }
    if (!first || u.sort) setSort(u.sort ?? initialSort);
    if (!first || u.page > 1) setPage(u.page);
  };
  useEffect(() => {
    if (!ownsUrl) return;
    const { pathname } = location;
    const search = location.search.replace(/^\?/, "");
    const came = lastPath.current !== null && lastPath.current !== pathname;
    lastPath.current = pathname;
    if (home.current === null) {
      home.current = pathname;
      applyUrl(new URLSearchParams(search), true);
      written.current = search;
      setHydrated(true);
      return;
    }
    if (pathname !== home.current) return;
    const params = new URLSearchParams(search);
    const ours = [...params.keys()].some(
      (k) => k === "q" || k === "sort" || k === "page" || k.startsWith("f."),
    );
    if (came && !ours) {
      restoring.current = true; // closed a drawer with navigate(".."): write the view back
      return;
    }
    if (search === written.current) return;
    written.current = search;
    applyUrl(params, false);
  }, [ownsUrl, location.pathname, location.search]);
  const filterSig = filters.map((f) => `${f.id}=${filterValue(f)}`).join("&");
  const sortSig = sort ? `${sort.column}.${sort.direction}` : "";
  useEffect(() => {
    if (!ownsUrl || !hydrated || home.current !== location.pathname) return;
    const cur = new URLSearchParams(location.search);
    const isInitialSort =
      sort?.column === initialSort?.column && sort?.direction === initialSort?.direction;
    const state = {
      search: text.trim(),
      filters: Object.fromEntries(filters.map((f) => [f.id, filterValue(f)])),
      sort: isInitialSort ? undefined : sort,
      page: current,
    };
    const next = writeUrlState(cur, state).toString();
    const replace = restoring.current;
    restoring.current = false;
    if (next === cur.toString()) return;
    // Typing in search replaces the entry; a filter, sort or page change is a new one (Back).
    const onlyText =
      writeUrlState(cur, { ...state, search: readUrlState(cur, filterIds).search }).toString() ===
      cur.toString();
    written.current = next;
    void navigate(
      { pathname: location.pathname, search: next ? `?${next}` : "", hash: location.hash },
      { replace: replace || onlyText, preventScrollReset: true, state: location.state },
    );
  }, [ownsUrl, hydrated, location.pathname, text, filterSig, sortSig, current]);

  // Drop selections that no longer exist in the data.
  const selectedRows = useMemo(
    () => (rows ?? []).filter((r) => selected.has(getRowId(r))),
    [rows, selected, getRowId],
  );

  const visible = columns.filter((c) => !hidden.has(c.id));
  const hasRowMenu = rowActions.length > 0;

  const exportRows = useCallback(
    async (list: readonly T[], suffix = "") => {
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
    },
    [visible, displayId, loadRefs, csvFilename],
  );

  const perform = useCallback(
    (spec: ConfirmSpec | undefined, run: () => unknown) =>
      spec ? setConfirm({ spec, run }) : void run(),
    [],
  );

  // Pinned columns stay put on horizontal scroll; the primary one is pinned until changed.
  const pinned = useMemo(() => new Set(mem.pinned ?? [primary.id]), [mem.pinned, primary.id]);
  const grid: DataGridColumn<T>[] = useMemo(
    () =>
      [...visible.filter((c) => pinned.has(c.id)), ...visible.filter((c) => !pinned.has(c.id))].map(
        (c) => ({
          id: c.id,
          pinned: pinned.has(c.id) ? ("start" as const) : undefined,
          header: c.header,
          isRowHeader: c === primary,
          allowsSorting: Boolean(c.value && c.sortable !== false),
          align: c.align,
          width: mem.widths?.[c.id] ?? c.width,
          minWidth: c.minWidth ?? 80,
          allowsResizing: true,
          cellClassName: c.align === "end" ? "type-data" : undefined,
          cell: (row) => {
            const node = bidi(c.cell ? c.cell(row) : (c.value?.(row) ?? "—"));
            // The first row's name carries the table's row anchor (guides, AI spotlight).
            return rowGuideId && c === primary && getRowId(row) === firstRowId ? (
              <span className="contents" {...guideAttrs(rowGuideId)}>
                {node}
              </span>
            ) : (
              node
            );
          },
        }),
      ),
    [visible, primary, mem.widths, pinned, t, rowGuideId, firstRowId, getRowId],
  );
  const actionsColumn: DataGridColumn<T> | null = useMemo(
    () =>
      hasRowMenu
        ? {
            id: "__actions",
            header: <span className="sr-only">{t("console.table.actions")}</span>,
            width: 56,
            minWidth: 56,
            align: "end",
            pinned: "end",
            cell: (row: T) => (
              // data-row-id: how the row's right-click menu finds its row (rowContextMenu).
              <span className="contents" data-row-id={getRowId(row)}>
                <RowMenu actions={rowActions} row={row} title={titleOf(row)} onRun={perform} />
              </span>
            ),
          }
        : null,
    [hasRowMenu, rowActions, titleOf, perform, t, getRowId],
  );
  const columnsWithActions = useMemo(
    () => (actionsColumn ? [...grid, actionsColumn] : grid),
    [grid, actionsColumn],
  );

  const onSelectRow = useCallback((rowId: string, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(rowId);
      else next.delete(rowId);
      return next;
    });
  }, []);

  const clearAll = useCallback(() => {
    setText("");
    setLocal({});
    for (const f of filters) if (f.onChange) f.onChange(ALL);
  }, [filters]);

  // --- command center filter commands --------------------------------------------
  const filterCommands = useMemo(() => {
    if (filters.length === 0) return [];

    const activeFilterValues = Object.fromEntries(filters.map((f) => [f.id, filterValue(f)]));

    const specs = filterCommandSpecs(filters, activeFilterValues, ALL);

    const commands: Command[] = specs.map((spec) => ({
      id: `${tableId}:${spec.id}`,
      title: t("console.palette.filterBy", { filter: spec.filterLabel, value: spec.optionLabel }),
      group: "page",
      icon: <Funnel aria-hidden className="size-4 shrink-0 text-muted" />,
      run: () => {
        const f = filters.find((x) => x.id === spec.filterId);
        if (f) {
          if (f.onChange) f.onChange(spec.optionId);
          else setLocal((s) => ({ ...s, [f.id]: spec.optionId }));
        }
      },
    }));

    // Add "Clear all filters" command when filters are active
    if (activeFilters.length > 0) {
      commands.push({
        id: `${tableId}:filter.clear`,
        title: t("console.palette.filterClear"),
        group: "page",
        icon: <Funnel aria-hidden className="size-4 shrink-0 text-muted" />,
        run: clearAll,
      });
    }

    return commands;
  }, [filters, activeFilters.length, local, clearAll, t, tableId]);

  usePageCommands(t("console.palette.filterThisPage"), filterCommands);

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

  // Right-click / long-press on a row: the same actions as its row menu (3D.17).
  const rowContextMenu = useCallback(
    (el: Element): ContextMenuSpec | null => {
      const host = el.closest("[data-row-id], [role='row']");
      const id =
        host?.getAttribute("data-row-id") ??
        host?.querySelector("[data-row-id]")?.getAttribute("data-row-id");
      const row = id ? pageRows.find((r) => getRowId(r) === id) : undefined;
      if (!row) return null;
      const shown = visibleRowActions(rowActions, row);
      return {
        label: t("console.table.actionsFor", { title: titleOf(row) }),
        actions: shown,
        onAction: (key) => {
          const a = shown.find((x) => x.id === key);
          if (a) perform(a.confirm?.(row), () => a.onAction(row));
        },
      };
    },
    [pageRows, getRowId, rowActions, titleOf, perform, t],
  );

  // --- keyboard (#61): J / K move between rows, X selects, ⌘A selects all, V next view ------
  // ↵ opens the focused row (the grid's own row action); Space also selects.
  const bodyRef = useRef<HTMLDivElement>(null);
  const rowEls = () => [
    ...(bodyRef.current?.querySelectorAll<HTMLElement>('tbody [role="row"], li[data-row-id]') ??
      []),
  ];
  const focusedRow = () => rowEls().find((el) => el.contains(document.activeElement));
  const rowIdOf = (el: HTMLElement) =>
    el.dataset.key ??
    el.dataset.rowId ??
    el.querySelector<HTMLElement>("[data-row-id]")?.dataset.rowId ??
    null;
  const moveRow = (by: 1 | -1) => {
    const els = rowEls();
    if (!els.length) return;
    const at = els.findIndex((el) => el.contains(document.activeElement));
    const next = els[at < 0 ? 0 : Math.max(0, Math.min(els.length - 1, at + by))]!;
    const target =
      next.tagName === "LI"
        ? (next.querySelector<HTMLElement>("button, input, [tabindex]") ?? next)
        : next;
    target.focus();
    target.scrollIntoView({ block: "nearest" });
  };
  const hasRows = pageRows.length > 0;
  useShortcut(SHORTCUTS.rowNext, () => moveRow(1), hasRows);
  useShortcut(SHORTCUTS.rowPrev, () => moveRow(-1), hasRows);
  useShortcut(
    SHORTCUTS.rowSelect,
    () => {
      const el = focusedRow();
      const id = el ? rowIdOf(el) : null;
      if (id) onSelectRow(id, !selected.has(id));
    },
    selectable && hasRows,
  );
  useShortcut(
    SHORTCUTS.nextView,
    () => {
      const at = viewOptions.findIndex((v) => v.id === activeViewId);
      applyView(viewOptions[(at + 1) % viewOptions.length]!.id);
    },
    viewOptions.length > 1,
  );
  const onBodyKey = (e: React.KeyboardEvent) => {
    if (
      selectable &&
      (e.metaKey || e.ctrlKey) &&
      !e.altKey &&
      e.code === "KeyA" &&
      !isTypingTarget(e.target)
    ) {
      e.preventDefault();
      setSelected(new Set(view.map(getRowId)));
    }
  };

  // --- states ---------------------------------------------------------------------
  let body: ReactNode;
  if (query.isError && !rows) {
    body = <ErrorNote error={query.error} onRetry={() => void query.refetch()} />;
  } else if (!rows) {
    body = <LoadingRows desktop={desktop} />;
  } else if (!desktop && view.length === 0) {
    body = emptyNode;
  } else if (desktop) {
    const virtualized = shouldVirtualize(pageRows.length);
    // shortcut: rows must be one line while virtualised, extend the grid with measured heights if a table needs wrapped cells at 100 rows per page.
    body = (
      <DataGrid<T>
        aria-label={onView ? t("console.table.gridLabelPress", { label: ariaLabel }) : ariaLabel}
        className={clsx(
          compact && "[&_td]:py-1.5 [&_th]:py-1.5",
          query.isFetching && "opacity-70 transition-opacity",
          virtualized && "[&_td]:truncate [&_td]:whitespace-nowrap",
        )}
        allowsColumnResize
        columns={columnsWithActions}
        contentClassName="min-w-[720px] [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-[2]"
        data={pageRows}
        footer={
          <Footer
            current={current}
            pageSize={pageSize}
            pages={pages}
            total={view.length}
            onPage={setPage}
            onPageSize={(n) => remember({ pageSize: n })}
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
        virtualized={virtualized}
        rowHeight={compact ? ROW_HEIGHT.compact : ROW_HEIGHT.comfortable}
        headingHeight={40}
        onColumnResizeEnd={(w) => {
          const widths: Record<string, number> = { ...mem.widths };
          for (const [id, size] of w) if (typeof size === "number") widths[String(id)] = size;
          remember({ widths });
        }}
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
                <span className="type-small">{t("console.table.selectPage")}</span>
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
                rowId={id}
                guideId={rowGuideId && id === firstRowId ? rowGuideId : undefined}
                selectable={selectable}
                title={titleOf(row)}
                onRun={perform}
                onSelect={onSelectRow}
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
            onPageSize={(n) => remember({ pageSize: n })}
          />
        </div>
      </div>
    );
  }

  if (hasRowMenu && rows) body = <ContextMenu getMenu={rowContextMenu}>{body}</ContextMenu>;

  return (
    <Card className={clsx("min-w-0 gap-0 p-0", selected.size > 0 && "mb-24")}>
      <div className="flex flex-wrap items-end gap-3 p-4" role="search">
        <SavedViewsMenu
          activeId={activeViewId}
          canSave={canSaveView}
          views={viewOptions}
          onApply={applyView}
          onDelete={deletePersonalView}
          onSave={saveCurrentView}
        />
        {search !== false ? (
          <SearchFilter
            label={t("console.table.search")}
            placeholder={
              searchPlaceholder ?? t("console.table.searchPlaceholder", { plural: resource.plural })
            }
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
                      onChange={(v) => setFilter(f, v)}
                    />
                  ))}
                </div>
              </ResourceDrawer>
            </OverlaySheet>
          </>
        ) : filters.length ? (
          <FilterBar
            filters={filters}
            guideId={filtersGuideId}
            isOpen={pickerOpen}
            valueOf={filterValue}
            onChange={setFilter}
            onClearAll={clearAll}
            onOpenChange={setPickerOpen}
          />
        ) : null}
        <div className="ms-auto flex items-center gap-1">
          <ColumnCustomizer
            columns={columns.map((c) => ({
              id: c.id,
              label: c.header,
              defaultLabel: declared.find((d) => d.id === c.id)?.header ?? c.header,
              visible: !hidden.has(c.id),
              locked: Boolean(c.isPrimary) || c.hideable === false,
              renamable: c.renamable !== false && Boolean(c.header),
              name: mem.names?.[c.id] ?? "",
              pinned: pinned.has(c.id),
            }))}
            isCustomized={Boolean(mem.hidden || mem.order || mem.names || mem.widths || mem.pinned)}
            onPin={
              desktop
                ? (id) => {
                    const next = new Set(pinned);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    remember({ pinned: [...next] });
                  }
                : undefined
            }
            onReorder={(id, over) =>
              remember({
                order: reorderColumn(
                  columns.map((c) => c.id),
                  id,
                  over,
                ),
              })
            }
            onRename={(id, label) => {
              const names = { ...mem.names };
              if (label.trim()) names[id] = label;
              else delete names[id];
              remember({ names });
            }}
            onReset={() => {
              remember({
                hidden: undefined,
                order: undefined,
                names: undefined,
                widths: undefined,
                pinned: undefined,
              });
            }}
            onToggle={(id) => {
              const next = new Set(hidden);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              remember({ hidden: [...next] });
            }}
          />
          {desktop ? (
            <Button
              isIconOnly
              aria-label={t("console.table.densityNext", {
                density: compact
                  ? t("setting.option.density.comfortable")
                  : t("setting.option.density.compact"),
              })}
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
          ) : null}
          {/* Export is a page action: in the page header when it has a slot (kit adoption, row 12.35). */}
          <PageAction>
            <ShortcutButton
              isDisabled={view.length === 0}
              shortcut="pageExport"
              size="sm"
              variant="secondary"
              onPress={() => void exportRows(view)}
            >
              <ArrowDownToLine aria-hidden className="size-4" />
              {t("console.table.exportCsv")}
            </ShortcutButton>
          </PageAction>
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
      <div ref={bodyRef} aria-busy={query.isFetching || undefined} onKeyDown={onBodyKey}>
        {body}
      </div>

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
  onPageSize,
}: {
  current: number;
  pages: number;
  total: number;
  pageSize: number;
  onPage: (p: number) => void;
  onPageSize: (n: PageSize) => void;
}) {
  const t = useT();
  const { from, to } = pageRange(current, pageSize, total);
  return (
    <Pagination className="w-full flex-wrap justify-between gap-x-4 gap-y-2" size="sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Pagination.Summary className="type-small text-muted tabular-nums">
          {total === 0
            ? t("console.table.noRecords")
            : t("console.table.showing", { from, to, total })}
        </Pagination.Summary>
        <EnumCombobox
          hideLabel
          className="w-32"
          label={t("console.table.rowsPerPage")}
          options={PAGE_SIZES.map((n) => ({
            id: String(n),
            label: t("console.table.perPage", { count: n }),
          }))}
          value={String(pageSize)}
          onChange={(id) => id && onPageSize(Number(id) as PageSize)}
        />
      </div>
      {pages > 1 ? (
        <Pagination.Content>
          <Pagination.Item>
            <Pagination.Previous
              aria-label={t("console.table.previousPage")}
              isDisabled={current === 1}
              onPress={() => onPage(current - 1)}
            >
              <Pagination.PreviousIcon />
            </Pagination.Previous>
          </Pagination.Item>
          {pageWindow(current, pages).map((n, i) =>
            n === "gap" ? (
              <Pagination.Item key={`gap-${i}`}>
                <Pagination.Ellipsis />
              </Pagination.Item>
            ) : (
              <Pagination.Item key={n}>
                <Pagination.Link
                  aria-label={t("console.table.page", { page: n })}
                  isActive={n === current}
                  onPress={() => onPage(n)}
                >
                  {n}
                </Pagination.Link>
              </Pagination.Item>
            ),
          )}
          <Pagination.Item>
            <Pagination.Next
              aria-label={t("console.table.nextPage")}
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
  const t = useT();
  const sortable = columns.filter((c) => c.value && c.sortable !== false);
  if (!sortable.length) return null;
  const label = sortable.find((c) => c.id === sort?.column)?.header;
  return (
    <Dropdown>
      <Button size="sm" variant="ghost">
        {label ? t("console.table.sortBy", { column: label }) : t("console.table.sort")}
        {sort ? (sort.direction === "ascending" ? " ↑" : " ↓") : ""}
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label={t("console.table.sort")}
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
                    ? t("console.table.ascending")
                    : t("console.table.descending")}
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
  const t = useT();
  const shown = visibleRowActions(actions, row);
  if (shown.length === 0) return null;
  // Dangerous actions sit in their own section, below a divider, never next to "Edit".
  const safe = shown.filter((a) => a.tone !== "danger");
  const danger = shown.filter((a) => a.tone === "danger");
  const item = (a: RowAction<T>) => (
    <Dropdown.Item
      key={a.id}
      id={a.id}
      textValue={a.label}
      variant={a.tone === "danger" ? "danger" : undefined}
    >
      {a.icon ? <span className="flex size-4 shrink-0 items-center">{a.icon}</span> : null}
      <Label>{a.label}</Label>
    </Dropdown.Item>
  );
  return (
    <Dropdown>
      <Button
        isIconOnly
        aria-label={t("console.table.actionsFor", { title })}
        size="sm"
        variant="ghost"
      >
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="min-w-[220px]" placement="bottom end">
        <Dropdown.Menu
          aria-label={t("console.table.actionsFor", { title })}
          onAction={(key) => {
            const a = shown.find((x) => x.id === key);
            if (a) onRun(a.confirm?.(row), () => a.onAction(row));
          }}
        >
          <Dropdown.Section>{safe.map(item)}</Dropdown.Section>
          {safe.length && danger.length ? <Separator /> : null}
          {danger.length ? <Dropdown.Section>{danger.map(item)}</Dropdown.Section> : null}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

const CardRow = React.memo(function CardRow<T>({
  row,
  rowId,
  title,
  primary,
  columns,
  actions,
  selectable,
  isSelected,
  onSelect,
  onView,
  onRun,
  guideId,
}: {
  row: T;
  rowId: string;
  guideId?: string;
  title: string;
  primary: ResourceColumn<T>;
  columns: readonly ResourceColumn<T>[];
  actions: readonly RowAction<T>[];
  selectable: boolean;
  isSelected: boolean;
  onSelect: (id: string, on: boolean) => void;
  onView?: (row: T) => void;
  onRun: (spec: ConfirmSpec | undefined, run: () => unknown) => void;
}) {
  const t = useT();
  const render = (c: ResourceColumn<T>) => bidi(c.cell ? c.cell(row) : (c.value?.(row) ?? "—"));
  const subtitle = columns.filter((c) => c.card === "subtitle");
  const status = columns.find((c) => c.card === "status");
  const fields = columns.filter((c) => c.card === "field").slice(0, 3);
  const handleSelect = useCallback((on: boolean) => onSelect(rowId, on), [rowId, onSelect]);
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
              <dd className={clsx("type-small", c.align === "end" && "type-data")}>{render(c)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  );
  return (
    <li
      data-row-id={rowId}
      {...guideAttrs(guideId)}
      className={clsx(
        "flex items-start gap-3 px-4 py-3",
        isSelected && "bg-surface-secondary",
        "[content-visibility:auto] [contain-intrinsic-size:auto_76px]",
      )}
    >
      {selectable ? (
        <Checkbox
          aria-label={t("console.table.select", { title })}
          variant="secondary"
          className="mt-0.5 min-h-6 min-w-6"
          isSelected={isSelected}
          onChange={handleSelect}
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
          className="min-w-0 flex-1 rounded-control text-start outline-none focus-visible:ring-2 focus-visible:ring-focus"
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
        {visibleRowActions(actions, row).length ? (
          <RowMenu actions={actions} row={row} title={title} onRun={onRun} />
        ) : null}
      </div>
    </li>
  );
}) as <T>(props: {
  row: T;
  rowId: string;
  guideId?: string;
  title: string;
  primary: ResourceColumn<T>;
  columns: readonly ResourceColumn<T>[];
  actions: readonly RowAction<T>[];
  selectable: boolean;
  isSelected: boolean;
  onSelect: (id: string, on: boolean) => void;
  onView?: (row: T) => void;
  onRun: (spec: ConfirmSpec | undefined, run: () => unknown) => void;
}) => React.JSX.Element;

function LoadingRows({ desktop }: { desktop: boolean }) {
  const t = useT();
  // No flash for fast loads: show the skeleton only after ~300 ms.
  const [late, setLate] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setLate(true), 300);
    return () => clearTimeout(id);
  }, []);
  if (!late) return <div aria-busy="true" className="h-64" role="status" />;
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
