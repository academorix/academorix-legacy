import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useApi } from "./api-context";

export const securityKeys = {
  mine: ["identity", "me", "security"] as const,
  history: ["identity", "me", "security", "history"] as const,
  academy: ["identity", "security", "sign-ins"] as const,
  assistants: ["identity", "me", "assistant-connections"] as const,
  consent: (request: string) => ["identity", "assistant-connect", request] as const,
};

/** The member's connected AI assistants in the active academy (ACA-518). */
export const useAssistantConnections = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: securityKeys.assistants,
    queryFn: () => api.assistantConnections(),
    enabled,
  });
};

/** Disconnect an assistant: its tokens stop at once. */
export const useRevokeAssistantConnection = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string }) => api.revokeAssistantConnection(input),
    onSettled: () => qc.invalidateQueries({ queryKey: securityKeys.assistants }),
  });
};

/** The consent page's facts for a parked authorize request (never refetched: it is spent). */
export const useAssistantConsent = (request: string, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: securityKeys.consent(request),
    queryFn: () => api.assistantConsent({ request }),
    enabled: enabled && Boolean(request),
    retry: false,
    staleTime: Infinity,
  });
};

/** Allow or deny; the answer says where to send the browser (the assistant's return URL). */
export const useDecideAssistantConsent = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { request: string; approve: boolean }) => api.decideAssistantConsent(input),
    onSettled: () => qc.invalidateQueries({ queryKey: securityKeys.assistants }),
  });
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
