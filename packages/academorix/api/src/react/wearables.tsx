import type { Id, SuggestionStatus } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { newIdempotencyKey } from "../core/idempotency";
import type { WearableSessionQuery, WearablesClient } from "../coaching/wearables";
import { useApi } from "./api-context";

/*
 * Wearables (Footbar) hooks. Every key sits under "wearables". An approved
 * suggestion doesn't write the rating — it pre-fills the coach's assessment form
 * (`approvedSuggestionValues`) — but deciding refreshes "athlete"/"admin" reads too.
 */

export const wearableKeys = {
  status: (athleteId: string) => ["wearables", "status", athleteId] as const,
  sessions: (q: WearableSessionQuery) => ["wearables", "sessions", q] as const,
  session: (id: string) => ["wearables", "session", id] as const,
  teamLoad: (teamId: string, weeks: number) => ["wearables", "teamLoad", teamId, weeks] as const,
  eventLoad: (eventId: string) => ["wearables", "eventLoad", eventId] as const,
  suggestions: (q?: { status?: SuggestionStatus; athleteId?: string }) =>
    ["wearables", "suggestions", q ?? {}] as const,
  epts: (sessionId: string) => ["wearables", "epts", sessionId] as const,
  integration: ["wearables", "integration"] as const,
};

const refresh = (qc: QueryClient, ...roots: string[]) =>
  Promise.all(["wearables", ...roots].map((r) => qc.invalidateQueries({ queryKey: [r] })));

// --- reads ---------------------------------------------------------------------------
export const useFootbarStatus = (athleteId: Id<"athlete"> | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: wearableKeys.status(athleteId ?? ""),
    queryFn: () => api.footbarStatus(athleteId!),
    enabled: !!athleteId,
  });
};

export const useWearableSessions = (q: WearableSessionQuery, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: wearableKeys.sessions(q),
    queryFn: () => api.wearableSessions(q),
    enabled,
  });
};

export const useWearableSession = (id: Id<"wearableSession"> | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: wearableKeys.session(id ?? ""),
    queryFn: () => api.wearableSession(id!),
    enabled: !!id,
  });
};

export const useTeamLoad = (teamId: Id<"team"> | undefined, weeks = 6) => {
  const api = useApi();
  return useQuery({
    queryKey: wearableKeys.teamLoad(teamId ?? "", weeks),
    queryFn: () => api.teamLoad({ teamId: teamId!, weeks }),
    enabled: !!teamId,
  });
};

export const useEventLoad = (eventId: Id<"event"> | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: wearableKeys.eventLoad(eventId ?? ""),
    queryFn: () => api.eventLoad(eventId!),
    enabled: !!eventId,
  });
};

export const useAttributeSuggestions = (q?: {
  status?: SuggestionStatus;
  athleteId?: Id<"athlete">;
}) => {
  const api = useApi();
  return useQuery({
    queryKey: wearableKeys.suggestions(q),
    queryFn: () => api.attributeSuggestions(q),
  });
};

/** Polls while Footbar prepares the timeline (it answered 503 + Retry-After). */
export const useEptsTimeline = (sessionId: Id<"wearableSession"> | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: wearableKeys.epts(sessionId ?? ""),
    queryFn: () => api.eptsTimeline(sessionId!),
    enabled: !!sessionId,
    refetchInterval: (q) => {
      const d = q.state.data;
      return d?.status === "preparing" ? Math.max(1, d.retryAfterS ?? 3) * 1000 : false;
    },
  });
};

export const useFootbarIntegration = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: wearableKeys.integration,
    queryFn: () => api.footbarIntegration(),
    enabled: opts.enabled ?? true,
  });
};

// --- writes (idempotency key added here; reuse `idempotencyKey` to retry one intent) ---
type Keyed<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };
type Input<K extends keyof WearablesClient> = Parameters<WearablesClient[K]>[0];

function useWearableWrite<
  K extends
    | "connectFootbar"
    | "confirmFootbarConnect"
    | "disconnectFootbar"
    | "decideSuggestion"
    | "fetchEpts",
>(method: K, roots: readonly string[] = []) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Keyed<Input<K>>) =>
      (api[method] as (a: Input<K>) => ReturnType<WearablesClient[K]>)({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Input<K>) as Promise<Awaited<ReturnType<WearablesClient[K]>>>,
    onSettled: () => refresh(qc, ...roots),
  });
}

/** Records consent and returns the Footbar authorize URL (open it, or confirm directly when `sandbox`). */
export const useConnectFootbar = () => useWearableWrite("connectFootbar");
export const useConfirmFootbarConnect = () => useWearableWrite("confirmFootbarConnect");
export const useDisconnectFootbar = () => useWearableWrite("disconnectFootbar");
export const useDecideSuggestion = () => useWearableWrite("decideSuggestion", ["athlete", "admin"]);
export const useFetchEpts = () => useWearableWrite("fetchEpts");

/** A fresh cost quote each time the confirmation opens (not cached). */
export const useQuoteEpts = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (sessionId: Id<"wearableSession">) => api.quoteEpts(sessionId),
  });
};
