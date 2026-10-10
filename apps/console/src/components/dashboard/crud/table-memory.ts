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

export interface TableMemory {
  pageSize?: PageSize;
  hidden?: string[];
  order?: string[];
  widths?: Record<string, number>;
  views?: TableView[];
}

const MAX_VIEWS = 20;
const isStrList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

/** Keep only well-formed fields; anything else is dropped. */
export function sanitizeMemory(raw: unknown): TableMemory {
  if (typeof raw !== "object" || raw === null) return {};
  const r = raw as Record<string, unknown>;
  const out: TableMemory = {};
  if (PAGE_SIZES.includes(r.pageSize as PageSize)) out.pageSize = r.pageSize as PageSize;
  if (isStrList(r.hidden)) out.hidden = r.hidden;
  if (isStrList(r.order)) out.order = r.order;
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
      .slice(0, MAX_VIEWS);
  return out;
}

export const memoryKey = (tableId: string) => `academorix.console.table.${tableId}`;

export function readMemory(tableId: string): TableMemory {
  try {
    const s = window.localStorage.getItem(memoryKey(tableId));
    return sanitizeMemory(s ? JSON.parse(s) : null);
  } catch {
    return {};
  }
}

export function writeMemory(tableId: string, memory: TableMemory): void {
  try {
    window.localStorage.setItem(memoryKey(tableId), JSON.stringify(sanitizeMemory(memory)));
  } catch {
    /* storage blocked: the layout lasts for this tab */
  }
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
