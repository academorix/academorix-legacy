import { useLoadRecordRefs, useRecordByDisplayId } from "@academorix/api/react";
import { parseDisplayId } from "@academorix/domain";

import { guideAttrs } from "@/components/platform/guide-anchor";
import { notify } from "@/components/platform/notify";
import { useRegisterUiActions } from "@/components/platform/ui-tools/runner";
import { listOnPath } from "@/components/platform/ui-tools/runner-model";
import { DisplayId } from "@/components/platform/records/display-id";
import { useT } from "@/components/i18n/i18n";
import { ArrowDownToLine, Ellipsis, Funnel, LayoutRows3, Bars } from "@gravity-ui/icons";
import {
  Button,
  Card,
  Checkbox,
  Dropdown,
  Label,
  Pagination,
  Separator,
  Skeleton,
  Tooltip,
} from "@heroui/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { clsx } from "clsx";
import React, { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { ColumnCustomizer, ContextMenu, type ContextMenuSpec } from "@/components/platform";
import { type Command, usePageCommands } from "@/components/platform/command-center/registry";
import { filterCommandSpecs } from "@/components/platform/command-center/filter-commands";
import { SHORTCUTS, isTypingTarget } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";
import { useShellV2 } from "@/components/platform/page-info/shell-v2";

import { ALL, FilterSelect, SearchFilter, useDebounced } from "../filters";
import { EnumCombobox } from "../pickers";
import { EmptyState as PlatformEmptyState } from "@/components/platform/empty-state";
import { type PictogramName } from "../pictogram";
import { type SpotName } from "../spot-illustration";
import { OverlaySheet, ResourceDrawer, usePublishListOrder } from "../drawer";
import { ErrorNote } from "../ui";
import { PageAction } from "../layout/shell-layout";
import { BulkActionBar } from "./bulk-action-bar";
import { liftRowActions } from "./bulk-from-rows";
import { bulkConfirm, runBulk } from "./run-bulk";
import { FilterBar } from "./filter-bar";
import { ShortcutButton } from "./shortcut-button";
import { claimUrl, readUrlState, releaseUrl, writeUrlState } from "./url-state";
import { ConfirmDialog } from "./confirm-dialog";
import { downloadCsv, toCsv, withDisplayIdColumn } from "./csv";
import type {
  ListLayouts,
  BulkAction,
  ConfirmSpec,
  ListTotal,
  ResourceColumn,
  ResourceFilter,
  RowAction,
} from "./types";
import { placeActions, toBulkActions } from "@/components/platform/actions";
import { rowActionsOf, type ListActions } from "./action-defs";
import { GroupMenu, LayoutControl, ListMoreMenu, ListToolbar, SortMenu } from "./list-controls";
import { printOnce } from "../reports/print-lock";
import { BoardView } from "./board-view";
import { CalendarView } from "./calendar-view";
import { EditableCell } from "./editable-cell";
import { useListLayouts } from "./auto-layouts";
import { offeredLayouts, resolveLayout, sanitizeLayoutPref } from "./list-layouts";
import {
  ALL_VIEW,
  footerCounts,
  groupRows,
  isChanged,
  orderRowActions,
  readListUrl,
  resolveTab,
  writeListUrl,
  LIST_LAYOUTS,
  LIST_URL_KEYS,
  type ListLayout,
} from "./list-model";
import { GroupHeading } from "./group-heading";
import { RowQuick, ROW_QUICK_REVEAL } from "./row-quick";
import { useListKeys } from "./use-list-keys";
import { ViewTabs } from "./view-tabs";
import { visibleRowActions } from "./row-actions-visibility";
import type { Resource } from "./use-resource";
import { shouldVirtualize, ROW_HEIGHT } from "./virtualize";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  deleteView,
  orderColumns,
  pageWindow,
  readLayoutPref,
  readMemory,
  reorderColumn,
  sameState,
  saveView,
  viewFromState,
  writeLayoutPref,
  writeMemory,
  type PageSize,
  type TableMemory,
  type TableView,
  type TableViewState,
} from "./table-memory";
import { useIsDesktopTable, useMediaQuery } from "./use-media-query";
import { SavedViewsMenu, type ViewOption } from "./saved-views-menu";

/** Comfortable row of the new list anatomy (board "Rows": 10 / 12 px padding under 14 / 20 px text). */
const ROW_COMFORTABLE_V2 = 59;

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
  /**
   * The list's actions declared through the action system (R1-11): the row menu and the bulk bar
   * are read from it, and cost decides the confirmation. Replaces `rowActions` and `bulkActions`;
   * the page renders `runner.host` once.
   */
  actions?: ListActions<T>;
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
  /**
   * `false`: no CSV export at all (the page's Export button and shortcut, the selection's export),
   * for a list whose rows never leave the console as a file (the safeguarding case queue, CTO 3
   * Dec). Default true.
   */
  exportable?: boolean;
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
  /**
   * Figures for the footer over the rows the list shows (the selected ones while rows are
   * selected): a money sum, a count. New list anatomy only.
   */
  totals?: (rows: readonly T[]) => readonly ListTotal[];
  /**
   * The other layouts this list supports (R1-34): a board grouped by a field it names and a
   * calendar on a date field it names. The view switch offers only what is declared; the layout a
   * person picks is remembered for them. New list anatomy only.
   */
  layouts?: ListLayouts<T>;
  /**
   * Every list also gets the layouts it did not declare when its columns allow them (R1-34): a
   * read-only board by its status (or another groupable) column and a calendar on a date column.
   * Set false for a list where they would mislead.
   */
  autoLayouts?: boolean;
  /**
   * Built-in views after the first chip (FinanceInvoices: Open, Overdue, Drafts, Void). Each sets
   * filters only, on top of no search and the first sort; it is never renamed or deleted, and its
   * note carries one short warning ("AED 2,300.00 overdue"). New list anatomy and the views menu.
   */
  presetViews?: readonly PresetView[];
  /**
   * Rows that are archived (board ListRows): drawn faded in every layout, with "Archived" read
   * out beside the row's name, so the fading is never the only signal. The row still opens and
   * keeps its actions (Restore is one of them).
   */
  isArchived?: (row: T) => boolean;
}

/** A built-in view of a list: filter id → option id; filters it leaves out stay at "all". */
export interface PresetView {
  id: string;
  label: string;
  filters: Readonly<Record<string, string>>;
  note?: { text: string; tone: "warning" | "danger" };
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
  rowActions: declaredRowActions = [],
  actions,
  onView,
  bulkActions: declaredBulkActions = [],
  empty,
  csvFilename,
  exportable = true,
  tableId = csvFilename,
  initialSort,
  pageSize: initialPageSize = DEFAULT_PAGE_SIZE,
  selectable = true,
  displayId,
  rowGuideId,
  filtersGuideId,
  totals,
  layouts: declaredLayouts,
  autoLayouts = true,
  presetViews,
  isArchived,
}: ResourceTableProps<T>) {
  const t = useT();
  // The new list anatomy (R1-12) rides with the new shell (`console.shell.v2`).
  const v2 = useShellV2();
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
        return publicId ? <DisplayId inRow={v2} publicId={publicId} /> : "—";
      },
      card: "field",
      csv: false,
      minWidth: 168,
      // The board's default columns do not include the ID: the Columns popover turns it on.
      defaultHidden: v2,
    };
    const at = declared.findIndex((c) => c.isPrimary) + 1;
    return [...declared.slice(0, at), idColumn, ...declared.slice(at)];
  }, [declared, displayId, rows, t, v2]);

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
  // The list anatomy's own state, all of it in the address: the tab the views sit on, the layout, the group.
  const [tab, setTab] = useState(ALL_VIEW);
  const layouts = useListLayouts(declaredLayouts, autoLayouts && v2, columns, rows);
  const offered = useMemo(() => offeredLayouts(layouts), [layouts]);
  // What the person asked for is kept as asked: a board found only once the rows arrive still opens.
  const savedLayout = () => sanitizeLayoutPref(readLayoutPref(tableId), LIST_LAYOUTS) ?? "table";
  const [wantedLayout, setLayout] = useState<ListLayout>(savedLayout);
  const layout = resolveLayout(wantedLayout, offered);
  const chooseLayout = (next: ListLayout) => {
    setLayout(next);
    writeLayoutPref(tableId, next);
  };
  const [group, setGroup] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const rowActions = useMemo(
    () => (actions ? rowActionsOf(actions) : declaredRowActions),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the defs change as a page re-renders
    [actions?.defs, actions?.runner, declaredRowActions],
  );
  const [confirm, setConfirm] = useState<{ spec: ConfirmSpec; run: () => unknown } | null>(null);

  const primary = columns.find((c) => c.isPrimary) ?? columns[0]!;
  const titleOf = useCallback((row: T) => String(primary.value?.(row) ?? ""), [primary]);

  const filterValue = useCallback((f: ResourceFilter<T>) => f.value ?? local[f.id] ?? ALL, [local]);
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

  // Built-in views, shaped as saved ones so the tabs, counts, "Changed" and the address treat them
  // alike; their columns are the person's own, so column visibility never makes one "Changed".
  const presets: TableView[] = useMemo(
    () =>
      (presetViews ?? []).map((p) => ({
        id: p.id,
        label: p.label,
        filters: { ...Object.fromEntries(filters.map((f) => [f.id, ALL])), ...p.filters },
        search: "",
        sort: initialSort,
        hidden: [...hidden],
      })),
    [presetViews, filters, initialSort, hidden],
  );
  const allViews = useMemo(() => [...presets, ...(mem.views ?? [])], [presets, mem.views]);
  const isPreset = (id: string) => presets.some((p) => p.id === id);

  // Current state from filter values, text, sort, hidden
  const currentState = useCallback(
    (): TableViewState => ({
      filters: Object.fromEntries(filters.map((f) => [f.id, filterValue(f)])),
      search: text.trim(),
      sort,
      hidden: [...hidden],
    }),
    [filters, filterValue, text, sort, hidden],
  );

  // Build view options: built-in "All" + personal views from memory
  const viewOptions: ViewOption[] = useMemo(
    () => [
      {
        id: "__all",
        label: t("console.table.viewsAll", { plural: resource.plural }),
        group: "builtIn",
      },
      ...presets.map((v) => ({ id: v.id, label: v.label, group: "builtIn" as const })),
      ...(mem.views ?? []).map((v) => ({
        id: v.id,
        label: v.label,
        group: "personal" as const,
        deletable: true,
      })),
    ],
    [t, resource.plural, presets, mem.views],
  );

  // Determine active view: "__all" if current state matches default, first personal view that matches, or null
  const activeViewId: string | null = useMemo(() => {
    const curr = currentState();
    if (sameState(curr, defaultState, ALL)) return "__all";
    const viewMatch = allViews.find((v) => sameState(curr, v, ALL));
    return viewMatch?.id ?? null;
  }, [currentState, defaultState, allViews]);

  const canSaveView = activeViewId === null;

  // "Changed": the tab is on a view and the screen no longer matches it. The first tab is every
  // row with the person's own column choice, so column visibility never makes it "Changed".
  const currentNow = currentState();
  const tabChanged =
    v2 && isChanged(allViews, tab, currentNow, { ...defaultState, hidden: currentNow.hidden }, ALL);
  // Each chip's live count: the rows its saved filters and search hold. Only where this table can
  // tell (every filter the view sets has a `match`); a chip that cannot count shows no number.
  const tabCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!v2 || !rows) return counts;
    counts.set("__all", rows.length);
    for (const v of allViews) {
      const set = filters.filter((f) => (v.filters[f.id] ?? ALL) !== ALL);
      if (set.some((f) => !f.match)) continue;
      const needle = (v.search ?? "").trim().toLowerCase();
      const hay = (r: T) =>
        (search ? search(r) : columns.map((c) => c.value?.(r) ?? "").join(" ")).toLowerCase();
      counts.set(
        v.id,
        rows.filter(
          (r) =>
            set.every((f) => f.match!(r, v.filters[f.id]!)) &&
            (!needle || search === false || hay(r).includes(needle)),
        ).length,
      );
    }
    return counts;
  }, [v2, rows, allViews, filters, search, columns]);
  const tabViews = viewOptions.map((v) => ({
    id: v.id,
    label: v.label,
    personal: v.deletable,
    count: tabCounts.get(v.id) ?? null,
    note: presetViews?.find((p) => p.id === v.id)?.note,
  }));
  const updateTabView = () => {
    const base = (mem.views ?? []).find((v) => v.id === tab);
    if (!base) return;
    const next = { ...viewFromState(base.label, currentState()), id: base.id };
    remember({ views: (mem.views ?? []).map((v) => (v.id === base.id ? next : v)) });
    notify.success(t("console.list.viewUpdated", { name: base.label }));
  };

  // Apply a view: set each filter value, search, sort, and hidden
  const applyView = (viewId: string) => {
    setTab(viewId === "__all" ? ALL_VIEW : viewId);
    if (viewId === "__all") {
      // Apply default state
      for (const f of filters) {
        if (f.onChange) f.onChange(ALL);
        else setLocal((s) => ({ ...s, [f.id]: ALL }));
      }
      setText("");
      setSort(initialSort);
      // Which columns show is the person's own layout, not part of the first tab.
      if (!v2) remember({ hidden: defaultHidden });
    } else {
      const v = allViews.find((x) => x.id === viewId);
      if (!v) return;
      for (const f of filters) {
        const val = v.filters[f.id] ?? ALL;
        if (f.onChange) f.onChange(val);
        else setLocal((s) => ({ ...s, [f.id]: val }));
      }
      setText(v.search ?? "");
      setSort(v.sort);
      // A built-in view keeps the person's columns; a personal one brings its own.
      if (!isPreset(v.id)) remember({ hidden: v.hidden });
    }
  };

  // Save current state as a new view
  const saveCurrentView = (name: string) => {
    const state = currentState();
    const view = viewFromState(name, state);
    remember({ views: saveView(mem.views ?? [], view) });
    setTab(view.id);
    notify.success(t("console.table.viewSaved", { name }));
  };

  // Rename a personal view (the chip's menu); its id and filters stay.
  const renamePersonalView = (id: string, label: string) => {
    remember({ views: (mem.views ?? []).map((v) => (v.id === id ? { ...v, label } : v)) });
    notify.success(t("console.list.viewRenamed", { name: label }));
  };

  // Delete a personal view
  const deletePersonalView = (id: string) => {
    const view = (mem.views ?? []).find((v) => v.id === id);
    remember({ views: deleteView(mem.views ?? [], id) });
    if (tab === id) setTab(ALL_VIEW);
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
  const filterValues = filters.map((f) => f.value).join("|");
  useEffect(() => setPage(1), [q, local, filterValues]);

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
    if (v2) {
      // `?view=` first, so the filters written beside it (what was changed on top) win.
      const x = readListUrl(params);
      const wanted = resolveTab(allViews, x.view);
      if (wanted !== tab || !first) applyView(wanted);
      setLayout(x.layout ?? savedLayout());
      setGroup(x.group && columns.some((c) => c.id === x.group && c.group) ? x.group : null);
    }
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
    const urlQuery = location.search.replace(/^\?/, "");
    const came = lastPath.current !== null && lastPath.current !== pathname;
    lastPath.current = pathname;
    if (home.current === null) {
      home.current = pathname;
      applyUrl(new URLSearchParams(urlQuery), true);
      written.current = urlQuery;
      setHydrated(true);
      return;
    }
    if (pathname !== home.current) return;
    const params = new URLSearchParams(urlQuery);
    const ours = [...params.keys()].some(
      (k) =>
        k === "q" ||
        k === "sort" ||
        k === "page" ||
        k.startsWith("f.") ||
        (v2 && (LIST_URL_KEYS as readonly string[]).includes(k)),
    );
    if (came && !ours) {
      restoring.current = true; // closed a drawer with navigate(".."): write the view back
      return;
    }
    if (urlQuery === written.current) return;
    written.current = urlQuery;
    applyUrl(params, false);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- runs on an address change only: applyUrl is rebuilt every render and v2 is fixed per page, so listing them would re-apply the URL on every render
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
    const written2 = writeUrlState(cur, state);
    const next = (
      v2 ? writeListUrl(written2, { view: tab, layout, group: group ?? undefined }) : written2
    ).toString();
    const replace = restoring.current;
    restoring.current = false;
    if (next === cur.toString()) return;
    // Typing in search replaces the entry; a filter, sort or page change is a new one (Back).
    const onlyText =
      (v2
        ? writeListUrl(
            writeUrlState(cur, { ...state, search: readUrlState(cur, filterIds).search }),
            { view: tab, layout, group: group ?? undefined },
          )
        : writeUrlState(cur, { ...state, search: readUrlState(cur, filterIds).search })
      ).toString() === cur.toString();
    written.current = next;
    void navigate(
      { pathname: location.pathname, search: next ? `?${next}` : "", hash: location.hash },
      { replace: replace || onlyText, preventScrollReset: true, state: location.state },
    );
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- writes the URL when the table's state changes: filterSig and sortSig stand for filters, sort and their values; listing location.search or state would write back on every navigation
  }, [ownsUrl, hydrated, location.pathname, text, filterSig, sortSig, current, tab, layout, group]);

  // Drop selections that no longer exist in the data.
  const selectedRows = useMemo(
    () => (rows ?? []).filter((r) => selected.has(getRowId(r))),
    [rows, selected, getRowId],
  );

  const bulkActions = actions
    ? toBulkActions(
        placeActions(actions.defs, "bulk", selectedRows),
        actions.runner,
        t,
        selectedRows,
      )
    : liftRowActions(declaredRowActions, selectedRows, declaredBulkActions, {
        run: (sel, write, applies) => runBulk(t, sel, write, { applies }),
        confirm: (action, count, tone) => bulkConfirm(t, action, count, tone),
        noneApply: t("console.bulk.result.none"),
      });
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
            const shown = bidi(c.cell ? c.cell(row) : (c.value?.(row) ?? "—"));
            const archived = isArchived?.(row) ?? false;
            const edited = c.edit ? (
              <EditableCell edit={c.edit} row={row}>
                {shown}
              </EditableCell>
            ) : (
              shown
            );
            // Board ListRows: an archived row is faded, and its name says so to a screen reader.
            const node = archived ? (
              <span className="block min-w-0 opacity-60" data-archived="true">
                {edited}
                {c === primary ? (
                  <span className="sr-only">{`, ${t("console.lists.rows.archived")}`}</span>
                ) : null}
              </span>
            ) : (
              edited
            );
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
    [visible, primary, mem.widths, pinned, rowGuideId, firstRowId, getRowId, isArchived, t],
  );
  // New anatomy: the menu in the fixed order, with two quick icons beside it on hover.
  const menuActions = v2 ? orderRowActions(rowActions) : rowActions;
  const runQuick = useCallback(
    (a: RowAction<T>, row: T) => perform(a.confirm?.(row), () => a.onAction(row)),
    [perform],
  );
  const actionsColumn: DataGridColumn<T> | null = useMemo(
    () =>
      hasRowMenu
        ? {
            id: "__actions",
            header: <span className="sr-only">{t("console.table.actions")}</span>,
            width: v2 ? 112 : 56,
            minWidth: v2 ? 112 : 56,
            align: "end",
            pinned: "end",
            cell: (row: T) => (
              // data-row-id: how the row's right-click menu finds its row (rowContextMenu).
              <span className="contents" data-row-id={getRowId(row)}>
                <span className="flex items-center justify-end gap-0.5">
                  {v2 ? (
                    <RowQuick
                      actions={visibleRowActions(menuActions, row)}
                      row={row}
                      title={titleOf(row)}
                      onRun={runQuick}
                    />
                  ) : null}
                  <RowMenu actions={menuActions} row={row} title={titleOf(row)} onRun={perform} />
                </span>
              </span>
            ),
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- menuActions follows rowActions and v2
    [hasRowMenu, rowActions, v2, titleOf, perform, runQuick, t, getRowId],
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
  }, [filters, filterValue, activeFilters.length, clearAll, t, tableId]);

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

  // --- keyboard (#61, R1-12): J / K move between rows, X selects, Esc clears, ⌘A selects all,
  // V next view; ↵ opens the focused row (the grid's own row action). Shared with Athletes.
  const bodyRef = useRef<HTMLDivElement>(null);
  const hasRows = pageRows.length > 0;
  useListKeys({
    bodyRef,
    hasRows,
    selectable,
    selectedCount: selected.size,
    isSelected: (id) => selected.has(id),
    onToggle: onSelectRow,
    onClear: () => setSelected(new Set()),
  });
  useShortcut(
    SHORTCUTS.nextView,
    () => {
      const at = viewOptions.findIndex((v) => v.id === (v2 ? tab : activeViewId));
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

  // The footer's figures: over the filtered rows, or over the selection while rows are selected.
  const footerTotals =
    v2 && totals && rows
      ? {
          items: totals(selectedRows.length ? selectedRows : view),
          ofSelected: selectedRows.length,
        }
      : null;

  // --- states ---------------------------------------------------------------------
  // New anatomy: Table or Cards on a wide screen (phones are always cards), optionally grouped.
  const showTable = desktop && (!v2 || layout === "table");
  const showBoard = v2 && desktop && layout === "board" && Boolean(layouts?.board);
  const showCalendar = v2 && desktop && layout === "calendar" && Boolean(layouts?.calendar);
  const groupColumn = v2 && group ? columns.find((c) => c.id === group && c.group) : undefined;
  const groups = groupColumn
    ? groupRows(pageRows, (r) => groupColumn.group!(r)).map((g) => ({
        ...g,
        label: g.key || t("console.list.groupEmpty"),
      }))
    : null;
  const selectionChange = (ids: readonly string[]) => (keys: "all" | Set<React.Key>) => {
    const next = new Set(selected);
    for (const id of ids) next.delete(id);
    if (keys === "all") for (const id of ids) next.add(id);
    else for (const k of keys) next.add(String(k));
    setSelected(next);
  };
  const renderGrid = (data: readonly T[], first: boolean) => {
    // One grid per group shares fixed widths, so the columns line up from group to group.
    const gridColumns = groups
      ? columnsWithActions.map((c) => ({ ...c, width: c.width ?? c.minWidth ?? 160 }))
      : columnsWithActions;
    const virtualized = !groups && shouldVirtualize(data.length);
    const ids = data.map(getRowId);
    // shortcut: rows must be one line while virtualised, extend the grid with measured heights if a table needs wrapped cells at 100 rows per page.
    return (
      <DataGrid<T>
        aria-label={onView ? t("console.table.gridLabelPress", { label: ariaLabel }) : ariaLabel}
        className={clsx(
          compact && "[&_td]:py-1.5 [&_th]:py-1.5",
          // New anatomy: a chip or tag is one line, whatever its column's width.
          v2 && "[&_.chip]:whitespace-nowrap",
          query.isFetching && "opacity-70 transition-opacity",
          virtualized && "[&_td]:truncate [&_td]:whitespace-nowrap",
          !first && "[&_thead]:sr-only",
        )}
        allowsColumnResize
        columns={gridColumns}
        contentClassName="min-w-[720px] [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-[2]"
        data={[...data]}
        footer={
          first && !groups ? (
            <Footer
              current={current}
              pageSize={pageSize}
              pages={pages}
              selected={selected.size}
              total={view.length}
              totals={footerTotals}
              v2={v2}
              onPage={setPage}
              onPageSize={(n) => remember({ pageSize: n })}
            />
          ) : undefined
        }
        footerClassName="justify-between gap-3 flex-wrap"
        getRowId={getRowId}
        scrollContainerClassName={
          groups ? "overflow-x-auto" : "max-h-[min(70vh,760px)] overflow-auto"
        }
        selectedKeys={new Set(ids.filter((id) => selected.has(id)))}
        selectionMode={selectable ? "multiple" : "none"}
        showSelectionCheckboxes={selectable}
        sortDescriptor={sort}
        variant="secondary"
        renderEmptyState={() => emptyNode}
        virtualized={virtualized}
        rowHeight={compact ? ROW_HEIGHT.compact : v2 ? ROW_COMFORTABLE_V2 : ROW_HEIGHT.comfortable}
        headingHeight={v2 ? 42 : 40}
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
        onSelectionChange={selectionChange(ids)}
        onSortChange={(d) => setSort({ column: String(d.column), direction: d.direction })}
      />
    );
  };
  const cardRows = (list: readonly T[]) =>
    list.map((row) => {
      const id = getRowId(row);
      return (
        <CardRow
          key={id}
          actions={menuActions}
          columns={visible}
          isSelected={selected.has(id)}
          primary={primary}
          quick={v2}
          row={row}
          rowId={id}
          guideId={rowGuideId && id === firstRowId ? rowGuideId : undefined}
          isArchived={isArchived?.(row) ?? false}
          selectable={selectable}
          tile={v2 && desktop}
          title={titleOf(row)}
          onRun={perform}
          onSelect={onSelectRow}
          onView={onView}
        />
      );
    });
  const cardList = (list: readonly T[], label: string) => (
    <ul
      aria-label={label}
      className={clsx(
        v2 && desktop
          ? "grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3 p-4"
          : "divide-y divide-separator border-t border-separator",
      )}
    >
      {cardRows(list)}
    </ul>
  );

  let body: ReactNode;
  if (query.isError && !rows) {
    body = <ErrorNote error={query.error} onRetry={() => void query.refetch()} />;
  } else if (!rows) {
    body = <LoadingRows desktop={desktop} />;
  } else if (!showTable && view.length === 0) {
    body = emptyNode;
  } else if (showBoard && layouts?.board) {
    body = (
      <BoardView<T>
        ariaLabel={ariaLabel}
        board={layouts.board}
        getRowId={getRowId}
        rows={view}
        onOpen={onView}
      />
    );
  } else if (showCalendar && layouts?.calendar) {
    body = (
      <CalendarView<T>
        ariaLabel={ariaLabel}
        calendar={layouts.calendar}
        getRowId={getRowId}
        rows={view}
        onOpen={onView}
      />
    );
  } else if (showTable) {
    body = groups ? (
      <div className="space-y-4 pb-2">
        {groups.map((g, i) => (
          <section key={g.key} aria-label={g.label}>
            <GroupHeading count={g.rows.length} label={g.label} />
            {renderGrid(g.rows, i === 0)}
          </section>
        ))}
        <div className="border-t border-separator px-4 pt-3">
          <Footer
            current={current}
            pageSize={pageSize}
            pages={pages}
            selected={selected.size}
            total={view.length}
            totals={footerTotals}
            v2={v2}
            onPage={setPage}
            onPageSize={(n) => remember({ pageSize: n })}
          />
        </div>
      </div>
    ) : (
      renderGrid(pageRows, true)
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
        {groups
          ? groups.map((g) => (
              <section key={g.key} aria-label={g.label}>
                <GroupHeading count={g.rows.length} label={g.label} />
                {cardList(g.rows, g.label)}
              </section>
            ))
          : cardList(pageRows, ariaLabel)}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator px-4 py-3">
          <Footer
            current={current}
            pageSize={pageSize}
            pages={pages}
            selected={selected.size}
            total={view.length}
            totals={footerTotals}
            v2={v2}
            onPage={setPage}
            onPageSize={(n) => remember({ pageSize: n })}
          />
        </div>
      </div>
    );
  }

  if (hasRowMenu && rows) body = <ContextMenu getMenu={rowContextMenu}>{body}</ContextMenu>;

  const searchField =
    search !== false ? (
      <SearchFilter
        bare={v2}
        compact
        label={t("console.table.search")}
        placeholder={
          searchPlaceholder ?? t("console.table.searchPlaceholder", { plural: resource.plural })
        }
        value={text}
        onChange={setText}
      />
    ) : null;
  const columnCustomizer = (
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
        showTable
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
  );
  const densityButton = desktop ? (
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
  ) : null;
  // Board ListAnatomy "Print this list": the rows as shown, through the browser's print window
  // (which also saves as PDF). Same rule as the CSV: a list that is not exportable cannot print.
  const printList = () => printOnce();
  const exportButton = exportable ? (
    <ShortcutButton
      icon={<ArrowDownToLine aria-hidden className="size-4" />}
      isDisabled={view.length === 0}
      label={t("console.table.exportCsv")}
      shortcut="pageExport"
      size="sm"
      variant="secondary"
      onPress={() => void exportRows(view)}
    />
  ) : null;
  const filterControl =
    filters.length && phone ? (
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
        inPlace={v2}
        isOpen={pickerOpen}
        valueOf={filterValue}
        onChange={setFilter}
        onClearAll={clearAll}
        onOpenChange={setPickerOpen}
      />
    ) : null;

  return (
    <Card
      className={clsx("min-w-0 gap-0 p-0", selected.size > 0 && "mb-24", v2 && ROW_QUICK_REVEAL)}
    >
      {v2 ? (
        // Two bands of 32 px (board "Three bands above every list"): the view strip, then the one
        // toolbar line. The list's own title, count and main action sit in the page head above.
        <div className="flex flex-col gap-2 px-4 py-3 print:hidden" role="search">
          <ViewTabs
            activeId={tab}
            canSave={canSaveView || tabChanged}
            changed={tabChanged}
            tabs={tabViews}
            onApply={applyView}
            onDelete={deletePersonalView}
            onRename={renamePersonalView}
            onReset={() => applyView(tab)}
            onSave={saveCurrentView}
            onUpdate={updateTabView}
          />
          <ListToolbar
            label={t("console.list.toolbar")}
            end={
              <>
                {/* Export is a page action: in the page header when it has a slot (kit adoption, row 12.35). */}
                {exportButton ? <PageAction>{exportButton}</PageAction> : null}
                {desktop ? (
                  <LayoutControl
                    density={{ compact, onToggle: () => setCompact((c) => !c) }}
                    layouts={offered}
                    value={layout}
                    onChange={chooseLayout}
                  />
                ) : null}
                {desktop ? (
                  <SortMenu
                    iconOnly
                    columns={columns}
                    group={group}
                    sort={sort}
                    onGroup={setGroup}
                    onSort={setSort}
                  />
                ) : (
                  <GroupMenu columns={columns} group={group} onGroup={setGroup} />
                )}
                <Tooltip delay={300}>
                  <Tooltip.Trigger className="inline-flex">{columnCustomizer}</Tooltip.Trigger>
                  <Tooltip.Content placement="top">
                    {t("console.table.customizeColumns")}
                  </Tooltip.Content>
                </Tooltip>
                {/* One layout offered: no Layout button, so row height keeps its own button. */}
                {offered.length < 2 ? densityButton : null}
                <ListMoreMenu onPrint={exportable && view.length > 0 ? printList : undefined} />
              </>
            }
          >
            {searchField}
            {filterControl}
          </ListToolbar>
        </div>
      ) : null}
      {!v2 ? (
        <div className="flex flex-wrap items-end gap-3 p-4" role="search">
          <SavedViewsMenu
            activeId={activeViewId}
            canSave={canSaveView}
            views={viewOptions}
            onApply={applyView}
            onDelete={deletePersonalView}
            onSave={saveCurrentView}
          />
          {searchField}
          {filterControl}
          <div className="ms-auto flex items-center gap-1">
            {columnCustomizer}
            {densityButton}
            {/* Export is a page action: in the page header when it has a slot (kit adoption, row 12.35). */}
            {exportButton ? <PageAction>{exportButton}</PageAction> : null}
          </div>
        </div>
      ) : null}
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
          onExport={exportable ? () => void exportRows(selectedRows, "-selected") : undefined}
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
  selected = 0,
  totals = null,
  v2 = false,
  onPage,
  onPageSize,
}: {
  current: number;
  pages: number;
  total: number;
  pageSize: number;
  /** New anatomy: how many rows are selected. */
  selected?: number;
  /** New anatomy: the page's figures over the rows shown (or selected). */
  totals?: { items: readonly ListTotal[]; ofSelected: number } | null;
  v2?: boolean;
  onPage: (p: number) => void;
  onPageSize: (n: PageSize) => void;
}) {
  const t = useT();
  const { from, to } = footerCounts(current, pageSize, total, selected);
  return (
    <Pagination className="w-full flex-wrap justify-between gap-x-4 gap-y-2" size="sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Pagination.Summary className="type-small text-muted tabular-nums">
          {total === 0
            ? t("console.table.noRecords")
            : t("console.table.showing", { from, to, total })}
          {v2 && selected > 0 ? ` · ${t("console.bulk.selected", { count: selected })}` : ""}
        </Pagination.Summary>
        {totals && totals.items.length ? (
          <dl
            aria-label={
              totals.ofSelected
                ? t("console.list.totalsSelected", { count: totals.ofSelected })
                : t("console.list.totals")
            }
            className="type-small flex flex-wrap items-baseline gap-x-4 gap-y-1"
          >
            {totals.items.map((x) => (
              <div key={x.id} className="flex items-baseline gap-1.5">
                <dt className="text-muted">{x.label}</dt>
                <dd className="type-data font-semibold tabular-nums">{x.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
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
  quick,
  tile,
  isArchived = false,
}: {
  row: T;
  rowId: string;
  guideId?: string;
  /** Board ListRows: drawn faded, "Archived" read out with the title. */
  isArchived?: boolean;
  /** New anatomy: the two quick icons beside the menu. */
  quick?: boolean;
  /** New anatomy, wide screen: each row is its own card in a grid. */
  tile?: boolean;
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
      <span className="block min-w-0 font-semibold">
        {render(primary)}
        {isArchived ? (
          <span className="sr-only">{`, ${t("console.lists.rows.archived")}`}</span>
        ) : null}
      </span>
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
        tile && "rounded-surface border border-separator bg-surface",
        onView && "transition-colors hover:bg-surface-row-hover focus-within:bg-surface-row-hover",
        isSelected && "bg-surface-selected",
        isArchived && "opacity-60",
        "[content-visibility:auto] [contain-intrinsic-size:auto_76px]",
      )}
      data-archived={isArchived ? "true" : undefined}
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
          <span className="flex items-center gap-0.5">
            {quick ? (
              <RowQuick
                actions={visibleRowActions(actions, row)}
                row={row}
                title={title}
                onRun={(a, r) => onRun(a.confirm?.(r), () => a.onAction(r))}
              />
            ) : null}
            <RowMenu actions={actions} row={row} title={title} onRun={onRun} />
          </span>
        ) : null}
      </div>
    </li>
  );
}) as <T>(props: {
  row: T;
  rowId: string;
  guideId?: string;
  isArchived?: boolean;
  title: string;
  primary: ResourceColumn<T>;
  columns: readonly ResourceColumn<T>[];
  actions: readonly RowAction<T>[];
  selectable: boolean;
  isSelected: boolean;
  quick?: boolean;
  tile?: boolean;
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
          <Skeleton className="size-5 shrink-0" />
          <Skeleton className="h-3 flex-1" />
          <Skeleton className="h-3 w-24" />
        </div>
      ))}
    </div>
  );
}
