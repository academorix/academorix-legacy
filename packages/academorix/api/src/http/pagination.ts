/*
 * Cursor pagination. Every Encore list is `{ items, nextCursor }` with `limit` ≤ 100; a contract
 * method that returns a whole list walks the pages here, and one that returns a `Page<T>`
 * passes the caller's cursor straight through.
 */

export interface CursorPage<T> {
  items: readonly T[];
  nextCursor: string | null;
}

export const MAX_PAGE_SIZE = 100;

/** Clamp a caller's `limit` to 1..100 (undefined stays undefined → the server default). */
export function clampLimit(limit: number | undefined): number | undefined {
  if (limit === undefined) return undefined;
  return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(limit)));
}

/** Yields every page, following `nextCursor` until it is null. */
export async function* pages<T>(
  fetchPage: (cursor: string | undefined) => Promise<CursorPage<T>>,
  opts: { maxPages?: number } = {},
): AsyncGenerator<CursorPage<T>> {
  const max = opts.maxPages ?? 1000;
  let cursor: string | undefined;
  const seen = new Set<string>();
  for (let n = 0; n < max; n++) {
    const page = await fetchPage(cursor);
    yield page;
    if (!page.nextCursor || seen.has(page.nextCursor)) return;
    seen.add(page.nextCursor);
    cursor = page.nextCursor;
  }
}

/** Every item across every page. */
export async function collectAll<T>(
  fetchPage: (cursor: string | undefined) => Promise<CursorPage<T>>,
  opts: { maxPages?: number } = {},
): Promise<T[]> {
  const out: T[] = [];
  for await (const page of pages(fetchPage, opts)) out.push(...page.items);
  return out;
}
