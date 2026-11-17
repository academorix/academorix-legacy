import type { Id, SuggestionStatus } from "@academorix/domain";
import { useMutation, useQuery } from "@tanstack/react-query";

import type { WearableSessionQuery } from "../../wearables";
import { useApi } from "../api-context";
import { useIdempotentWrite } from "../idempotent-write";

/*
 * Wearables (Footbar) hooks. Generated (F15): the connect, confirm, disconnect and EPTS fetch
 * writes and the sessions read (`useWearableSessions`, sensitive: never cached) come from
 * `generated/hooks/wearables.ts`; the file next to this one (`../wearables.tsx`) re-exports them
 * under the names screens import. What stays here is hand-written: the other reads
 * (optional ids and their own argument shapes), `useDecideSuggestion` (the client composes two
 * endpoints: the decision and the suggestions list), the cost quote, and `wearableKeys`. Every key
 * sits under "wearables". An approved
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

// --- reads ---------------------------------------------------------------------------
export const useFootbarStatus = (athleteId: Id<"athlete"> | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: wearableKeys.status(athleteId ?? ""),
    queryFn: () => api.footbarStatus(athleteId!),
    enabled: !!athleteId,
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
function useWearableWrite<K extends "decideSuggestion">(method: K, roots: readonly string[] = []) {
  return useIdempotentWrite(method, { roots: ["wearables", ...roots] });
}

export const useDecideSuggestion = () => useWearableWrite("decideSuggestion", ["athlete", "admin"]);

/** A fresh cost quote each time the confirmation opens (not cached). */
export const useQuoteEpts = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (sessionId: Id<"wearableSession">) => api.quoteEpts(sessionId),
  });
};
