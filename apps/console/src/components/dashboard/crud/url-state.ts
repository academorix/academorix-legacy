/*
 * A table's view in the address bar (launch feedback #44 / #55): search, filters, sort and page,
 * so a filtered list is shareable and Back undoes a filter. Only the first table on a page owns
 * the URL (`claimUrl`); others keep their state in memory. Pure: `scripts/__tests__/table-url-state.test.mjs`.
 *
 *   ?q=ahmed&f.status=active&f.team=tm_1&sort=name.asc&page=2
 */

export interface TableUrlState {
  search: string;
  /** Filter id → option id; `all` (no filter) is never written. */
  filters: Record<string, string>;
  sort?: { column: string; direction: "ascending" | "descending" };
  page: number;
}

const ALL = "all";

export function readUrlState(params: URLSearchParams, filterIds: readonly string[]): TableUrlState {
  const filters: Record<string, string> = {};
  for (const id of filterIds) {
    const v = params.get(`f.${id}`);
    if (v) filters[id] = v.slice(0, 200);
  }
  const [column, dir] = (params.get("sort") ?? "").split(".");
  const page = Number(params.get("page"));
  return {
    search: (params.get("q") ?? "").slice(0, 200),
    filters,
    sort:
      column && (dir === "asc" || dir === "desc")
        ? { column, direction: dir === "asc" ? "ascending" : "descending" }
        : undefined,
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** `params` with this table's keys replaced by `state`; every other key is kept. */
export function writeUrlState(params: URLSearchParams, state: TableUrlState): URLSearchParams {
  const next = new URLSearchParams(params);
  // A copy: deleting while iterating the live key list skips keys.
  for (const k of Array.from(next.keys()))
    if (k === "q" || k === "sort" || k === "page" || k.startsWith("f.")) next.delete(k);
  if (state.search) next.set("q", state.search);
  for (const [id, v] of Object.entries(state.filters)) if (v && v !== ALL) next.set(`f.${id}`, v);
  if (state.sort)
    next.set(
      "sort",
      `${state.sort.column}.${state.sort.direction === "ascending" ? "asc" : "desc"}`,
    );
  if (state.page > 1) next.set("page", String(state.page));
  return next;
}

let owner: symbol | null = null;

/** The first table mounted on a page owns the URL; returns a release function. */
export function claimUrl(token: symbol): boolean {
  if (owner && owner !== token) return false;
  owner = token;
  return true;
}

export function releaseUrl(token: symbol): void {
  if (owner === token) owner = null;
}
