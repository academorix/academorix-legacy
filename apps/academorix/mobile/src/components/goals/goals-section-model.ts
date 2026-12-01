import { isNotAvailable } from "@academorix/api";

import { errorKind } from "@/src/components/ui/error-kind";
import { queryView } from "@/src/components/ui/query-view";

/**
 * What the goals section on a player profile shows (verdict F41). The section is an optional block:
 *
 * - `hidden`: the goals module is off here, or the read was refused or has nothing to show
 *   (not available, not allowed, not found). Nothing is drawn: not an alert (a refusal is not a
 *   fault) and never a skeleton that waits for an answer that will not come.
 * - `loading`: the read is still going (a skeleton).
 * - `error`: a real failure (no connection, a server error): the shared notice with Try again.
 * - `ready`: the goals (or the empty state) are shown.
 *
 * Pure: no React or native import.
 */
export type GoalsSectionView = "hidden" | "loading" | "error" | "ready";

export function goalsSectionView(
  moduleOn: boolean,
  q: { data: unknown; isError: boolean; error: unknown; fetchStatus: string },
  online: boolean,
): GoalsSectionView {
  if (!moduleOn) return "hidden";
  const view = queryView(q, online);
  if (view === "data") return "ready";
  if (view === "loading") return "loading";
  if (view === "notAvailable" || view === "notFound") return "hidden";
  // A refusal (permission_denied / unauthenticated) is a fact about the person, not a fault.
  if (q.isError && !isNotAvailable(q.error) && errorKind(q.error, online) === "forbidden")
    return "hidden";
  return "error";
}
