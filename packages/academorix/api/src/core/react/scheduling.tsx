import { useQuery } from "@tanstack/react-query";

import { endpointKeys } from "../generated/query-keys";
import type { ScheduleBoardQuery, SessionDraft, SessionMoveInput } from "../academy/scheduling";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * Scheduling hooks (agenda board, move/resize with conflict preview, the "New session"
 * flow, ICS feeds, staff calendar sync). A schedule write refreshes every read that
 * shows sessions: the board, event lists and details, coach/family home screens.
 *
 * Generated (row 14.4): the board, feeds, sync state and their writes come from
 * `generated/hooks/scheduling.ts` (`pnpm academorix gen hooks`). Four stay here:
 *   - the two previews are POST reads (a conflict check, not a write): no idempotency key, never
 *     retried, so they are not registry writes;
 *   - moving and cancelling send a `scope` (this session / the series), a field the generator's
 *     tenant-and-scope rule refuses as a parameter until the rule tells the two apart.
 */

export {
  useCalendarFeeds,
  useCalendarSync,
  useConnectCalendarMutation as useConnectCalendar,
  useCreateCalendarFeedMutation as useCreateCalendarFeed,
  useCreateSessionsMutation as useCreateSessions,
  useDisconnectCalendarMutation as useDisconnectCalendar,
  useRevokeCalendarFeedMutation as useRevokeCalendarFeed,
  useScheduleBoard,
  useSetCalendarSyncPrefsMutation as useSetCalendarSyncPrefs,
} from "../generated/hooks/scheduling";

export const scheduleKeys = {
  board: (q: ScheduleBoardQuery) => endpointKeys.scheduling.scheduleBoard(q),
  movePreview: (q: SessionMoveInput) => ["schedule", "movePreview", q] as const,
  draftPreview: (d: SessionDraft) => ["schedule", "draftPreview", d] as const,
  feeds: endpointKeys.scheduling.calendarFeeds(),
  sync: endpointKeys.scheduling.calendarSync(),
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

function useSessionWrite<K extends "moveSession" | "cancelSession">(method: K) {
  return useIdempotentWrite(method, { roots: SESSION_ROOTS });
}

export const useMoveSession = () => useSessionWrite("moveSession");
export const useCancelSession = () => useSessionWrite("cancelSession");
