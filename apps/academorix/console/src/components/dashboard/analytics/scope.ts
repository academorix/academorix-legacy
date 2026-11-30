import type { AnalyticsQuery } from "@academorix/api";
import { useActiveScope, useScopeLevels } from "@academorix/tenancy";
import { useMemo } from "react";

/*
 * The analytics view filter from the header scope switcher: the branch the person is looking
 * at (a team or anything under a branch narrows to that branch). "All" → no filter. A view
 * filter only — the server answers inside the caller's grants whatever is sent.
 */
export function useAnalyticsScope(): AnalyticsQuery {
  const { scope } = useActiveScope();
  const { scopes } = useScopeLevels();
  return useMemo(() => {
    let node = scope;
    const byId = new Map(scopes.map((s) => [s.id as string, s]));
    while (node && node.type !== "branch")
      node = node.parentId ? (byId.get(node.parentId) ?? null) : null;
    return node ? { branchScopeId: node.id } : {};
  }, [scope, scopes]);
}
