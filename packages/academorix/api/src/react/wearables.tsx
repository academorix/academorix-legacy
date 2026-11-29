import type { Id, SuggestionStatus } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import type { WearableSessionQuery, WearablesClient } from "../wearables";
import { useApi } from "./api-context";

import { endpointKeys } from "../generated/query-keys";

/*
 * Wearables (Footbar) hooks. Every key sits under "wearables". An approved
 * suggestion doesn't write the rating — it pre-fills the coach's assessment form
 * (`approvedSuggestionValues`) — but deciding refreshes "athlete"/"admin" reads too.
 *
 * Generated (ACA-183): 5 reads and 4 writes come from `generated/hooks/wearables.ts`
 * (`pnpm gen:hooks`; resource "wearables" in services/endpoints.json, the "wearables" domain of
 * hooks.config.json). Each read is keyed ["wearables", <name>, params]; a write refreshes
 * "wearables". This file keeps the names and arguments screens import.
 *
 * Stays here, with its reason:
 *   - `useTeamLoad`, `useEventLoad`: each combines two endpoints (the load and the team or event
 *     it belongs to), which one generated read cannot call.
 *   - `useEptsTimeline`: polls at the interval Footbar asked for (`retryAfterS`) while it prepares
 *     the timeline, decided from the answer.
 *   - `useDecideSuggestion`: its endpoint is the development domain's personal-best decision
 *     (`development.decidePbSuggestion`), which the registry holds once, under "development".
 *   - `useQuoteEpts`: a fresh cost quote each time the confirmation opens, taken on a press.
 */

export const wearableKeys = {
  status: (athleteId: string) => endpointKeys.wearables.footbarStatus(athleteId),
  sessions: (q: WearableSessionQuery) => endpointKeys.wearables.wearableSessions(q),
  session: (id: string) => endpointKeys.wearables.wearableSession(id),
  teamLoad: (teamId: string, weeks: number) => ["wearables", "teamLoad", teamId, weeks] as const,
  eventLoad: (eventId: string) => ["wearables", "eventLoad", eventId] as const,
  suggestions: (q?: { status?: SuggestionStatus; athleteId?: string }) =>
    endpointKeys.wearables.attributeSuggestions(q ?? {}),
  epts: (sessionId: string) => ["wearables", "epts", sessionId] as const,
  integration: endpointKeys.wearables.footbarIntegration(),
};

export {
  useAttributeSuggestions,
  useConfirmFootbarConnectMutation as useConfirmFootbarConnect,
  useConnectFootbarMutation as useConnectFootbar,
  useDisconnectFootbarMutation as useDisconnectFootbar,
  useFetchEptsMutation as useFetchEpts,
  useFootbarIntegration,
  useFootbarStatus,
  useWearableSession,
  useWearableSessions,
} from "../generated/hooks/wearables";

const refresh = (qc: QueryClient, ...roots: string[]) =>
  Promise.all(["wearables", ...roots].map((r) => qc.invalidateQueries({ queryKey: [r] })));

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

export const useDecideSuggestion = () => useWearableWrite("decideSuggestion", ["athlete", "admin"]);

/** A fresh cost quote each time the confirmation opens (not cached). */
export const useQuoteEpts = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (sessionId: Id<"wearableSession">) => api.quoteEpts(sessionId),
  });
};
