import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";

import { useApi } from "./api-context";

export const securityKeys = {
  mine: ["identity", "me", "security"] as const,
  history: ["identity", "me", "security", "history"] as const,
  academy: ["identity", "security", "sign-ins"] as const,
};

/** The active academy's members' recent sign-ins (`GET /identity/security/sign-ins`, `audit.view`). */
export const useAcademySignIns = (enabled = true) => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: securityKeys.academy,
    queryFn: ({ pageParam }) => api.academySignIns({ cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
};

/** The member's own recent sign-ins, newest first (`GET /identity/me/security/history`). */
export const useMySignInHistory = () => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: securityKeys.history,
    queryFn: ({ pageParam }) => api.mySignInHistory({ cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
};

/** The member's factors and the active academy's requirement (`GET /identity/me/security`). */
export const useMySecurity = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: securityKeys.mine,
    queryFn: () => api.mySecurity(),
    enabled,
    staleTime: 30_000,
  });
};

/** After a factor changes (passkey added / removed, two-step on / off, new backup codes). */
export const useRefreshMySecurity = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: securityKeys.mine });
};
