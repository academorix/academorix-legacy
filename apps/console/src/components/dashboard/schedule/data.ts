import type {
  CalendarFeedList,
  CalendarSyncState,
  ScheduleBoard,
  ScheduleBoardQuery,
  SessionDraft,
  SessionDraftPreview,
  SessionMoveInput,
  SessionMovePreview,
} from "@academorix/api";
import { useCustom, useCustomMutation, type BaseRecord, type HttpError } from "@refinedev/core";

import type { QueryView } from "../refine/hooks";

/*
 * The Schedule page reads and writes through Refine (`useCustom` / `useCustomMutation`
 * over the data provider's `schedule/*` routes) — not the api hooks directly. Query
 * errors render in place, so Refine's error toast is off for reads.
 */

function useRead<T>(
  url: string,
  query: object | null,
  opts: { keepPrevious?: boolean } = {},
): QueryView<T> {
  const { query: qy, result } = useCustom<T & BaseRecord, HttpError>({
    url,
    method: "get",
    config: { query: query ?? undefined },
    queryOptions: {
      enabled: query !== null,
      retry: false,
      ...(opts.keepPrevious ? { placeholderData: (prev: unknown) => prev } : {}),
    } as never,
    errorNotification: false,
  });
  return {
    data: qy.data ? (result.data as T) : undefined,
    isPending: qy.isPending,
    isFetching: qy.isFetching,
    isError: qy.isError,
    error: qy.error,
    refetch: qy.refetch,
  };
}

export const useBoard = (q: ScheduleBoardQuery | null) =>
  useRead<ScheduleBoard>("schedule/board", q, { keepPrevious: true });

/** The server's authoritative check for a drop (the Agenda shows a local preview while dragging). */
export const useMovePreview = (q: SessionMoveInput | null) =>
  useRead<SessionMovePreview>("schedule/move-preview", q);

export const useDraftPreview = (d: SessionDraft | null) =>
  useRead<SessionDraftPreview>("schedule/draft-preview", d);

export const useFeeds = (enabled = true) =>
  useRead<CalendarFeedList>("schedule/feeds", enabled ? {} : null);

export const useSync = () => useRead<CalendarSyncState>("schedule/sync", {});

/** Every schedule command (`post schedule/...`). Pass `meta.idempotencyKey` per intent. */
export const useScheduleCommand = <T = unknown>() => useCustomMutation<T & BaseRecord, HttpError>();
