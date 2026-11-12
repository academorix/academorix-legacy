import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { withIdempotencyKey } from "../endpoint-registry";
import { endpointKeys } from "../generated/query-keys";
import type { ScheduleBoardQuery, SessionDraft, SessionMoveInput } from "../scheduling";
import { useApi } from "./api-context";

/*
 * Scheduling hooks (agenda board, move/resize with conflict preview, the "New session"
 * flow, ICS feeds, staff calendar sync). A schedule write refreshes every read that
 * shows sessions: the board, event lists and details, coach/family home screens.
 *
 * Generated (row 14.4): the board, feeds, sync state and their writes come from
 * `generated/hooks/scheduling.ts` (`pnpm gen:hooks`). Four stay here:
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

type Input<K extends "moveSession" | "cancelSession"> = Omit<
  Parameters<AcademorixClient[K]>[0],
  "idempotencyKey"
> & { idempotencyKey?: string };

function useSessionWrite<K extends "moveSession" | "cancelSession">(method: K) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Input<K>) =>
      (api[method] as (i: Parameters<AcademorixClient[K]>[0]) => ReturnType<AcademorixClient[K]>)(
        withIdempotencyKey(input) as unknown as Parameters<AcademorixClient[K]>[0],
      ),
    onSettled: () => Promise.all(SESSION_ROOTS.map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
}

export const useMoveSession = () => useSessionWrite("moveSession");
export const useCancelSession = () => useSessionWrite("cancelSession");
