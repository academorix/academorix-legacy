/*
 * The rules of a list that is read a cursor page at a time (no React): what the rows of the pages
 * loaded so far are, what the foot says, and when the next page is asked for by itself. The
 * cursor is the server's: this never reads, builds or compares one; a changed filter, sort or
 * search is a changed query key, so its list starts again at the first page (`listKeyOf`).
 * Moved from apps/oversight/oversight/src/functions/cursor-list.function.ts (ACA-1292), which now
 * re-exports it.
 */

export interface PageOf<T> {
  items: readonly T[];
  /** Rows matching the query across every page: the server's count, never counted here. */
  total: number;
  /** Absent on the last page. */
  nextCursor?: string;
}

export interface ListSnapshot<T> {
  /** Every row loaded so far, in the server's order, a row that came twice kept once. */
  rows: readonly T[];
  /** The server's count (`undefined` until the first page). */
  total: number | undefined;
  /** How many pages are in. */
  pages: number;
  /** The last page loaded has a cursor: there is more to ask for. */
  hasMore: boolean;
}

/**
 * The rows of the pages loaded so far. A page can repeat a row the previous one ended with (a row
 * that moved while the list was open); it is kept once, where it first stood.
 */
export function snapshotOf<T>(
  pages: readonly PageOf<T>[] | undefined,
  getId: (row: T) => string,
): ListSnapshot<T> {
  if (!pages || pages.length === 0) return { rows: [], total: undefined, pages: 0, hasMore: false };
  const seen = new Set<string>();
  const rows: T[] = [];
  for (const page of pages) {
    for (const row of page.items) {
      const id = getId(row);
      if (seen.has(id)) continue;
      seen.add(id);
      rows.push(row);
    }
  }
  const last = pages[pages.length - 1]!;
  return { rows, total: last.total, pages: pages.length, hasMore: last.nextCursor !== undefined };
}

/** What the foot of a list shows. */
export type FootState =
  /** The last page is in: the foot says so. */
  | "end"
  /** More to ask for: the "Load more" button (and the scroll sentinel). */
  | "more"
  /** A following page is on its way. */
  | "loading"
  /** A following page failed: the rows stay, the foot offers "try again". */
  | "error";

export function footState(input: {
  hasMore: boolean;
  fetchingNext: boolean;
  nextFailed: boolean;
}): FootState {
  if (input.fetchingNext) return "loading";
  if (input.nextFailed) return "error";
  return input.hasMore ? "more" : "end";
}

/** Pages asked for by scrolling before the button is the only way on (a long list is the user's call). */
export const AUTO_LOAD_PAGES = 5;

/**
 * Is the next page asked for by itself? Only when the foot is in view, nothing is loading or
 * failed (a failed page waits for the person), and fewer than `AUTO_LOAD_PAGES` pages are in.
 * The button works whatever this says.
 */
export function shouldAutoLoad(input: {
  foot: FootState;
  inView: boolean;
  pages: number;
  /** Rows already fill the box, so a page that lands will not be asked for blindly. */
  max?: number;
}): boolean {
  return input.foot === "more" && input.inView && input.pages < (input.max ?? AUTO_LOAD_PAGES);
}

/**
 * The key of one list's query: its filters, sort, search and page size, but never a cursor. When
 * it changes the list is another list and starts at the first page; when it does not, a repaint
 * keeps every page it had.
 */
export function listKeyOf(query: Readonly<Record<string, unknown>>): string {
  const keys = Object.keys(query)
    .filter((k) => k !== "cursor" && query[k] !== undefined)
    .sort();
  return JSON.stringify(keys.map((k) => [k, query[k]]));
}

/**
 * What the table says of its selection when it is made of the rows loaded. The header box ticks
 * the rows loaded, not every row that matches: `partial` says so when more match than are loaded.
 */
export function selectionNote(input: {
  loaded: number;
  total: number | undefined;
  /** How many of the loaded rows are ticked. */
  ticked: number;
}): { allLoaded: boolean; partial: boolean } {
  const allLoaded = input.loaded > 0 && input.ticked >= input.loaded;
  return {
    allLoaded,
    partial: allLoaded && input.total !== undefined && input.total > input.loaded,
  };
}

/** How many skeleton rows a loading list draws: more of them where the rows are thinner. */
export function skeletonRows(density: "comfortable" | "compact" | "dense"): number {
  return density === "dense" ? 14 : density === "compact" ? 10 : 8;
}

/**
 * The chosen rows in the order the server listed them: the rows loaded first, in their order,
 * then any chosen on an earlier view of the list (kept in the order they were chosen). A screen
 * that needs "the first of the chosen" (the oldest waiting) takes the server's answer, it never
 * orders the rows itself.
 */
export function inServerOrder<T>(
  chosen: ReadonlyMap<string, T>,
  loaded: readonly T[],
  getId: (row: T) => string,
): T[] {
  const out: T[] = [];
  const done = new Set<string>();
  for (const row of loaded) {
    const id = getId(row);
    if (chosen.has(id) && !done.has(id)) {
      out.push(chosen.get(id) as T);
      done.add(id);
    }
  }
  for (const [id, row] of chosen) if (!done.has(id)) out.push(row);
  return out;
}
