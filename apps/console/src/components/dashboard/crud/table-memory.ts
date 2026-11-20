/*
 * What a table remembers per person and per table (spec 051 D8): rows per page, hidden
 * columns, column order, column widths and personal saved views. Kept in localStorage under
 * `academorix.console.table.<tableId>`; ids and layout only, never row data. Shared and
 * default views need a backend (task 6.3). Pure: `scripts/*.test.mjs` runs it.
 */

export const PAGE_SIZES = [10, 20, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 20;

export interface TableView {
  id: string;
  label: string;
  /** Filter id → option id (`all` = no filter). */
  filters: Record<string, string>;
  search?: string;
  sort?: { column: string; direction: "ascending" | "descending" };
  hidden?: string[];
}

export type TableViewState = Pick<TableView, "filters" | "search" | "sort" | "hidden">;

export interface TableMemory {
  pageSize?: PageSize;
  hidden?: string[];
  order?: string[];
  /** Personal column titles (id → label) for columns that allow renaming. */
  names?: Record<string, string>;
  widths?: Record<string, number>;
  /** Columns pinned to the start edge (#55); absent = the primary column. */
  pinned?: string[];
  views?: TableView[];
}

const MAX_VIEWS = 20;
const isStrList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

/** Clamp to the server limits in `validateTableLayouts` so a save is never refused. */
function clampView(v: TableView): TableView {
  const out: TableView = {
    ...v,
    id: v.id.slice(0, 80),
    label: v.label.trim().slice(0, 60),
    filters: Object.fromEntries(
      Object.entries(v.filters)
        .filter(([, x]) => typeof x === "string")
        .slice(0, 30)
        .map(([k, x]) => [k, x.slice(0, 200)]),
    ),
  };
  if (typeof v.search === "string") out.search = v.search.slice(0, 200);
  else delete out.search;
  if (Array.isArray(v.hidden))
    out.hidden = v.hidden.filter((h) => typeof h === "string").slice(0, 60);
  return out;
}

/** Keep only well-formed fields; anything else is dropped. */
export function sanitizeMemory(raw: unknown): TableMemory {
  if (typeof raw !== "object" || raw === null) return {};
  const r = raw as Record<string, unknown>;
  const out: TableMemory = {};
  if (PAGE_SIZES.includes(r.pageSize as PageSize)) out.pageSize = r.pageSize as PageSize;
  if (isStrList(r.hidden)) out.hidden = r.hidden.slice(0, 60);
  if (isStrList(r.order)) out.order = r.order.slice(0, 60);
  if (isStrList(r.pinned)) out.pinned = r.pinned.slice(0, 60);
  if (typeof r.names === "object" && r.names !== null) {
    const n: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.names))
      if (typeof v === "string" && v.trim()) n[k] = v.trim().slice(0, 40);
    out.names = n;
  }
  if (typeof r.widths === "object" && r.widths !== null) {
    const w: Record<string, number> = {};
    for (const [k, v] of Object.entries(r.widths))
      if (typeof v === "number" && v >= 40 && v <= 2000) w[k] = Math.round(v);
    out.widths = w;
  }
  if (Array.isArray(r.views))
    out.views = r.views
      .filter(
        (v): v is TableView =>
          typeof v === "object" &&
          v !== null &&
          typeof (v as TableView).id === "string" &&
          typeof (v as TableView).label === "string" &&
          typeof (v as TableView).filters === "object" &&
          (v as TableView).filters !== null,
      )
      .slice(0, MAX_VIEWS)
      .map(clampView);
  return out;
}

/*
 * Keyed by user AND academy so a second person on a shared device never reads (or syncs) the
 * first one's views. Until a scope is set nothing is read or written.
 */
let scope: string | null = null;

export function setMemoryScope(userId: string | null, tenantId: string | null): void {
  scope = userId && tenantId ? `${userId}.${tenantId}` : null;
}

const scopePrefix = () => (scope ? `academorix.console.table.${scope}.` : null);

export const memoryKey = (tableId: string) =>
  `${scopePrefix() ?? "academorix.console.table.-."}${tableId}`;

export function readMemory(tableId: string): TableMemory {
  if (!scope) return {};
  try {
    const s = window.localStorage.getItem(memoryKey(tableId));
    return sanitizeMemory(s ? JSON.parse(s) : null);
  } catch {
    return {};
  }
}

const subscribers = new Set<(tableId: string) => void>();

export function subscribeMemory(listener: (tableId: string) => void): () => void {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

export function writeMemory(tableId: string, memory: TableMemory): void {
  if (!scope) return;
  try {
    window.localStorage.setItem(memoryKey(tableId), JSON.stringify(sanitizeMemory(memory)));
    for (const listener of subscribers) listener(tableId);
  } catch {
    /* storage blocked: the layout lasts for this tab */
  }
}

export function readAllMemory(): Record<string, TableMemory> {
  const out: Record<string, TableMemory> = {};
  try {
    const prefix = scopePrefix();
    if (!prefix) return out;
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(prefix)) {
        const tableId = key.slice(prefix.length);
        try {
          const raw = window.localStorage.getItem(key);
          if (raw) {
            const mem = sanitizeMemory(JSON.parse(raw));
            if (Object.keys(mem).length > 0) out[tableId] = mem;
          }
        } catch {
          /* malformed entry: skip */
        }
      }
    }
  } catch {
    /* storage blocked */
  }
  return out;
}

export function mergeLayouts(
  local: Record<string, TableMemory>,
  server: Record<string, TableMemory>,
): Record<string, TableMemory> {
  const out: Record<string, TableMemory> = {};
  // Add server tables (sanitized, dropping empty)
  for (const [tableId, mem] of Object.entries(server)) {
    const sanitized = sanitizeMemory(mem);
    if (Object.keys(sanitized).length > 0) out[tableId] = sanitized;
  }
  // Overwrite with local entries (this device is freshest)
  for (const [tableId, mem] of Object.entries(local)) {
    const sanitized = sanitizeMemory(mem);
    if (Object.keys(sanitized).length > 0) out[tableId] = sanitized;
  }
  return out;
}

/**
 * Columns in the remembered order. Ids no longer present are dropped; columns the memory
 * doesn't know (added since) follow, in their declared order.
 */
export function orderColumns<C extends { id: string }>(
  columns: readonly C[],
  order: readonly string[] | undefined,
): C[] {
  if (!order?.length) return [...columns];
  const known = new Map(columns.map((c) => [c.id, c]));
  const out: C[] = order.flatMap((id) => (known.has(id) ? [known.get(id)!] : []));
  return [...out, ...columns.filter((c) => !out.includes(c))];
}

/** Move `id` one step earlier (-1) or later (+1) in `ids`. */
export function moveColumn(ids: readonly string[], id: string, by: -1 | 1): string[] {
  const i = ids.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= ids.length) return [...ids];
  const next = [...ids];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

/** Add or replace a personal view (by label, case-insensitive), newest first, capped. */
export function saveView(views: readonly TableView[], view: TableView): TableView[] {
  const rest = views.filter((v) => v.label.toLowerCase() !== view.label.toLowerCase());
  return [view, ...rest].slice(0, MAX_VIEWS);
}

/**
 * Page numbers to show: first, last, the current page ±1, and the first four pages while near
 * the start (`1 2 3 4 … 20`), with "…" where numbers are skipped.
 */
export function pageWindow(current: number, pages: number): (number | "gap")[] {
  const keep = new Set([1, pages, current - 1, current, current + 1]);
  if (current <= 3) for (const n of [2, 3, 4]) keep.add(n);
  if (current >= pages - 2) for (const n of [pages - 1, pages - 2, pages - 3]) keep.add(n);
  const nums = [...keep].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  return nums.flatMap((n, i) => (i > 0 && n - nums[i - 1]! > 1 ? ["gap" as const, n] : [n]));
}

/** 1-based "Showing from–to of total" bounds for a page. */
export function pageRange(current: number, pageSize: number, total: number) {
  return {
    from: total === 0 ? 0 : (current - 1) * pageSize + 1,
    to: Math.min(current * pageSize, total),
  };
}

/** Move `id` to the position of `over` (drag and drop). */
export function reorderColumn(ids: readonly string[], id: string, over: string): string[] {
  const from = ids.indexOf(id);
  const to = ids.indexOf(over);
  if (from < 0 || to < 0 || from === to) return [...ids];
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

/** Build a view from a state snapshot; id from label. */
export function viewFromState(label: string, state: TableViewState): TableView {
  return {
    id: `view:${label.toLowerCase().trim()}`,
    label,
    filters: state.filters,
    search: state.search,
    sort: state.sort,
    hidden: state.hidden,
  };
}

/** Compare view state for equality; missing filter = allValue, case-insensitive search, order-independent hidden. */
export function sameState(a: TableViewState, b: TableViewState, allValue: string): boolean {
  const aFilters = a.filters ?? {};
  const bFilters = b.filters ?? {};
  const allKeys = new Set([...Object.keys(aFilters), ...Object.keys(bFilters)]);
  for (const key of allKeys) {
    const av = aFilters[key] ?? allValue;
    const bv = bFilters[key] ?? allValue;
    if (av !== bv) return false;
  }
  const aSearch = (a.search ?? "").trim().toLowerCase();
  const bSearch = (b.search ?? "").trim().toLowerCase();
  if (aSearch !== bSearch) return false;
  const aSort = a.sort;
  const bSort = b.sort;
  if (aSort || bSort) {
    if (!aSort || !bSort) return false;
    if (aSort.column !== bSort.column || aSort.direction !== bSort.direction) return false;
  }
  const aHidden = [...(a.hidden ?? [])].sort();
  const bHidden = [...(b.hidden ?? [])].sort();
  if (aHidden.length !== bHidden.length) return false;
  for (let i = 0; i < aHidden.length; i++) {
    if (aHidden[i] !== bHidden[i]) return false;
  }
  return true;
}

/** Remove a view by id, preserving order. */
export function deleteView(views: readonly TableView[], id: string): TableView[] {
  return views.filter((v) => v.id !== id);
}

// --- the layout a person last chose (R1-34) ---------------------------------------------------
/*
 * Which layout (Table, Cards, Board, Calendar) a person picked for a list. Kept beside the table
 * memory but under its own key: the server's `tables.layouts` shape (`validateTableLayouts`) does
 * not know a `layout` field yet, so it stays on this device until that validator allows it.
 */

const layoutKey = (tableId: string) =>
  scope ? `academorix.console.layout.${scope}.${tableId}` : null;

export function readLayoutPref(tableId: string): string | null {
  const key = layoutKey(tableId);
  if (!key) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLayoutPref(tableId: string, layout: string): void {
  const key = layoutKey(tableId);
  if (!key) return;
  try {
    window.localStorage.setItem(key, layout);
  } catch {
    /* storage blocked: the choice lasts for this tab */
  }
}
