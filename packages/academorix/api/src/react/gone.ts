import { isApiError } from "../core/errors";

/**
 * A record that answered before and now answers `not_found` is gone for this member: removed, or
 * hidden from them (their own report hides a post, comment or live stream at once). React Query
 * keeps the last good answer through a failed refetch; for these records that copy must not stay
 * on screen — a live stream would keep playing for the person who just reported it.
 */
export function withoutGone<Q extends { data: unknown; isError: boolean; error: unknown }>(
  query: Q,
): Q {
  return query.data !== undefined && query.isError && isApiError(query.error, "not_found")
    ? { ...query, data: undefined }
    : query;
}
