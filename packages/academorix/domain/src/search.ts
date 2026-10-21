/*
 * The command-center search contract (§10.13, row 2.69). Every service answers `GET /<svc>/search?q=`
 * on its own tables (a `pg_trgm` GIN index behind each matched column, RLS unchanged) with these
 * hits; the console fans out and merges. A hit carries only what the caller's list already shows.
 */

export const SEARCH_KINDS = [
  "athlete",
  "guardian",
  "team",
  "document",
  "staff",
  "invoice",
  "order",
  "session",
  "lead",
] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export interface SearchHitBase<K extends SearchKind = SearchKind> {
  kind: K;
  /** The record's public id. */
  id: string;
  title: string;
  subtitle: string | null;
  /** The record's scope node (public `scp_` id) when the source knows it. */
  scopeId?: string | null;
}

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 80;
export const SEARCH_DEFAULT_LIMIT = 5;
export const SEARCH_MAX_LIMIT = 10;

/** Validate `q` / `limit` once for every service: an error message, or the trimmed term + limit. */
export function parseSearchRequest(
  q: string | undefined,
  limit: number | undefined,
): { error: string } | { term: string; limit: number } {
  const term = q?.trim() ?? "";
  if (term.length < SEARCH_MIN_LENGTH) return { error: "q needs 2+ characters" };
  if (term.length > SEARCH_MAX_LENGTH) return { error: "q is too long" };
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > SEARCH_MAX_LIMIT))
    return { error: "limit is 1–10" };
  return { term, limit: limit ?? SEARCH_DEFAULT_LIMIT };
}

/** `%term%` for ILIKE with the LIKE wildcards escaped: the term is literal text. */
export const likePattern = (term: string) => `%${term.replace(/[\\%_]/g, "\\$&")}%`;
