import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import type { ScheduleBoardQuery, SessionDraft, SessionMoveInput } from "../scheduling";
import { useApi } from "./api-context";

/*
 * Scheduling hooks (agenda board, move/resize with conflict preview, the "New session"
 * flow, ICS feeds, staff calendar sync). A schedule write refreshes every read that
 * shows sessions: the board, event lists and details, coach/family home screens.
 */

export const scheduleKeys = {
  board: (q: ScheduleBoardQuery) => ["schedule", "board", q] as const,
  movePreview: (q: SessionMoveInput) => ["schedule", "movePreview", q] as const,
  draftPreview: (d: SessionDraft) => ["schedule", "draftPreview", d] as const,
  feeds: ["schedule", "feeds"] as const,
  sync: ["schedule", "sync"] as const,
  calendar: ["schedule", "calendar"] as const,
};

const SESSION_ROOTS = [
  "schedule",
  "events",
  "event",
  "coachToday",
  "team",
  "family",
  "myTeams",
  "admin",
];

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (a: infer A) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

function useScheduleWrite<K extends keyof AcademorixClient>(method: K, roots: readonly string[]) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<Arg<K>>) => {
      const full = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>;
      return (
        api[method] as (
          a: Arg<K>,
        ) => Promise<Awaited<ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>>>
      )(full);
    },
    onSettled: () => Promise.all(roots.map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
}

// --- reads -------------------------------------------------------------------
export const useScheduleBoard = (q: ScheduleBoardQuery | null) => {
  const api = useApi();
  return useQuery({
    queryKey: scheduleKeys.board(q ?? { from: "", to: "" }),
    queryFn: () => api.scheduleBoard(q!),
    enabled: q !== null,
    placeholderData: keepPreviousData,
  });
};

/** Live conflict check while dragging; `null` until there's a candidate. */
export const useSessionMovePreview = (q: SessionMoveInput | null) => {
  const api = useApi();
  return useQuery({
    queryKey: scheduleKeys.movePreview(
      q ?? { eventId: "evt_" as SessionMoveInput["eventId"], start: "", end: "" },
    ),
    queryFn: () => api.previewSessionMove(q!),
    enabled: q !== null,
    retry: false,
    staleTime: 5_000,
  });
};

/** The "New session" Review step; `null` until the draft is complete. */
export const useSessionDraftPreview = (d: SessionDraft | null) => {
  const api = useApi();
  return useQuery({
    queryKey: scheduleKeys.draftPreview(d ?? ({} as SessionDraft)),
    queryFn: () => api.previewSessionDraft(d!),
    enabled: d !== null,
    retry: false,
  });
};

export const useCalendarFeeds = () => {
  const api = useApi();
  return useQuery({ queryKey: scheduleKeys.feeds, queryFn: () => api.calendarFeeds() });
};

/** The academy's zone and season; `enabled` false while signed out or without an academy. */
export const useScheduleCalendar = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: scheduleKeys.calendar,
    queryFn: () => api.scheduleCalendar(),
    enabled,
    staleTime: 60 * 60_000,
  });
};

export const useCalendarSync = () => {
  const api = useApi();
  return useQuery({ queryKey: scheduleKeys.sync, queryFn: () => api.calendarSync() });
};

// --- writes ------------------------------------------------------------------
export const useMoveSession = () => useScheduleWrite("moveSession", SESSION_ROOTS);
export const useCancelSession = () => useScheduleWrite("cancelSession", SESSION_ROOTS);
export const useCreateSessions = () => useScheduleWrite("createSessions", SESSION_ROOTS);
export const useCreateCalendarFeed = () => useScheduleWrite("createCalendarFeed", ["schedule"]);
export const useRevokeCalendarFeed = () => useScheduleWrite("revokeCalendarFeed", ["schedule"]);
export const useConnectCalendar = () => useScheduleWrite("connectCalendar", ["schedule"]);
export const useDisconnectCalendar = () => useScheduleWrite("disconnectCalendar", ["schedule"]);
export const useSetCalendarSyncPrefs = () => useScheduleWrite("setCalendarSyncPrefs", ["schedule"]);
