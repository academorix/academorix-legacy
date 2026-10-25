import { isApiError, isNotAvailable } from "@academorix/api";

export type QueryView =
  | "data"
  | "loading"
  | "offline"
  | "notAvailable"
  | "notFound"
  | "forbidden"
  | "error";

/**
 * Which state a query screen shows. Offline wins over a generic error and over a paused
 * fetch: React Query pauses queries while offline, so without this a cold screen would
 * show its skeleton forever.
 */
export function queryView(
  q: { data: unknown; isError: boolean; error: unknown; fetchStatus: string },
  online: boolean,
): QueryView {
  if (q.data !== undefined) return "data";
  if (q.isError) {
    if (isNotAvailable(q.error)) return "notAvailable";
    // A stale or mistyped link (bad id or key, checked here or by the server) is "not found":
    // retrying can't fix it (MOB-019).
    if (
      isApiError(q.error, "not_found") ||
      isApiError(q.error, "invalid_argument") ||
      (q.error instanceof Error && q.error.name === "InvalidInputError")
    )
      return "notFound";
    if (isApiError(q.error, "permission_denied")) return "forbidden";
    return online ? "error" : "offline";
  }
  return !online || q.fetchStatus === "paused" ? "offline" : "loading";
}

/** The query a waiting screen reports on: the first without data, else the first (`QueryPending`). */
export const firstPending = <Q extends { data: unknown }>(queries: readonly Q[]): Q =>
  queries.find((q) => q.data === undefined) ?? queries[0]!;
