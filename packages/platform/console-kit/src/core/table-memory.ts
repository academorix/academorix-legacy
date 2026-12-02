/*
 * What a table remembers per browser and per table: rows per page and hidden columns (no React).
 * Kept in localStorage under `<prefix><tableId>`, the prefix the app's `ConsoleKitProvider` names;
 * ids and layout only, never row data. Column order, names, widths, pins and saved views are the
 * console's own and are not here. Moved from
 * apps/oversight/oversight/src/components/kit-console/table-memory.ts (ACA-1292).
 */

/** How many rows a page of a list may have. */
export type PageSize = 10 | 20 | 50 | 100;

/** The page sizes offered, smallest first. */
export const PAGE_SIZES = [10, 20, 50, 100] as const satisfies readonly PageSize[];

/** The page size when the person has not chosen one. */
export const DEFAULT_PAGE_SIZE: PageSize = 20;

/** What one table remembers. */
export interface TableMemory {
  pageSize?: PageSize;
  hidden?: string[];
}

/** Most hidden column ids kept for one table. */
const MAX_HIDDEN = 60;

const isStrList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

const isPageSize = (v: unknown): v is PageSize => (PAGE_SIZES as readonly unknown[]).includes(v);

/**
 * Keep only well-formed fields; anything else is dropped.
 *
 * @param raw - what was stored (or handed in)
 * @returns the fields that are well formed
 */
export function sanitizeMemory(raw: unknown): TableMemory {
  if (typeof raw !== "object" || raw === null) return {};
  const r = raw as Record<string, unknown>;
  const out: TableMemory = {};
  if (isPageSize(r.pageSize)) out.pageSize = r.pageSize;
  if (isStrList(r.hidden)) out.hidden = r.hidden.slice(0, MAX_HIDDEN);
  return out;
}

/**
 * The storage key of one table's memory.
 *
 * @param prefix - the app's prefix (`ConsoleKitSettings.tableMemoryPrefix`)
 * @param tableId - the table
 * @returns `<prefix><tableId>`
 */
export const memoryKey = (prefix: string, tableId: string): string => `${prefix}${tableId}`;

/**
 * One table's memory, or nothing when storage is blocked or holds something else.
 *
 * @param prefix - the app's prefix
 * @param tableId - the table
 * @returns the well-formed fields stored
 */
export function readMemory(prefix: string, tableId: string): TableMemory {
  try {
    const s = window.localStorage.getItem(memoryKey(prefix, tableId));
    return sanitizeMemory(s ? JSON.parse(s) : null);
  } catch {
    return {};
  }
}

/**
 * Store one table's memory (only its well-formed fields).
 *
 * @param prefix - the app's prefix
 * @param tableId - the table
 * @param memory - what to keep
 */
export function writeMemory(prefix: string, tableId: string, memory: TableMemory): void {
  try {
    window.localStorage.setItem(memoryKey(prefix, tableId), JSON.stringify(sanitizeMemory(memory)));
  } catch {
    /* storage blocked: the layout lasts for this tab */
  }
}
