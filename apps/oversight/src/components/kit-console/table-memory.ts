// Local copy: to be replaced by the shared UI kit after launch (see apps/console/src/components/dashboard/crud/table-memory.ts)
import { useCallback, useState } from "react";

/*
 * What a table remembers per browser and per table: rows per page and hidden columns. Kept in
 * localStorage under `academorix.oversight.table.<tableId>`; ids and layout only, never row
 * data. Column order, names, widths, pins and saved views are the console's and are not here.
 */

export const PAGE_SIZES = [10, 20, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 20;
/** The most rows one request may ask for (`PageQuery.limit`). */
export const MAX_ROWS = 100;

export interface TableMemory {
  pageSize?: PageSize;
  hidden?: string[];
}

const isStrList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

/** Keep only well-formed fields; anything else is dropped. */
export function sanitizeMemory(raw: unknown): TableMemory {
  if (typeof raw !== "object" || raw === null) return {};
  const r = raw as Record<string, unknown>;
  const out: TableMemory = {};
  if (PAGE_SIZES.includes(r.pageSize as PageSize)) out.pageSize = r.pageSize as PageSize;
  if (isStrList(r.hidden)) out.hidden = r.hidden.slice(0, 60);
  return out;
}

export const memoryKey = (tableId: string) => `academorix.oversight.table.${tableId}`;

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

/** A table's memory, read once and written through on every change. */
export function useTableMemory(tableId: string) {
  const [mem, setMem] = useState<TableMemory>(() => readMemory(tableId));
  const remember = useCallback(
    (patch: Partial<TableMemory>) =>
      setMem((m) => {
        // Two parts of one page may each hold this memory (the page's paging and the table's
        // columns): write over what is stored now, never over this copy's older picture of it.
        writeMemory(tableId, { ...readMemory(tableId), ...patch });
        return { ...m, ...patch };
      }),
    [tableId],
  );
  return [mem, remember] as const;
}

/**
 * Paging for a list the server pages by `limit`: the remembered page size is the first page,
 * "Show more" asks for one page more of the same list (up to the server's limit), and a changed
 * filter starts over (`reset`).
 */
export function useListPaging(tableId: string) {
  const [mem, remember] = useTableMemory(tableId);
  const pageSize = mem.pageSize ?? DEFAULT_PAGE_SIZE;
  const [extra, setExtra] = useState(0);
  const limit = Math.min(MAX_ROWS, pageSize + extra);
  return {
    pageSize,
    limit,
    canShowMore: limit < MAX_ROWS,
    setPageSize: useCallback(
      (n: PageSize) => {
        setExtra(0);
        remember({ pageSize: n });
      },
      [remember],
    ),
    showMore: useCallback(() => setExtra((e) => e + pageSize), [pageSize]),
    reset: useCallback(() => setExtra(0), []),
  };
}
