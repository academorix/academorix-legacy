import type {
  AcademorixClient,
  CalendarSyncPrefs,
  ScheduleBoardQuery,
  SessionCancelInput,
  SessionDraft,
  SessionMoveInput,
} from "@academorix/api";
import type { CalendarProvider, FeedOwner, Id } from "@academorix/domain";
import type { CustomParams } from "@refinedev/core";

/*
 * Scheduling calls served through Refine's `custom` (`useCustom` reads are GET,
 * `useCustomMutation` commands are POST). The idempotency key comes from the caller's
 * `meta.idempotencyKey` (one per dialog / flow open) so a retry replays the same write.
 */

type Route = (api: AcademorixClient, p: CustomParams, key: string) => Promise<unknown>;

const q = <T>(p: CustomParams) => p.query as T;
const body = <T>(p: CustomParams) => p.payload as T;

export const SCHEDULE_ROUTES: Readonly<Record<string, Route>> = {
  "get schedule/board": (api, p) => api.scheduleBoard(q<ScheduleBoardQuery>(p)),
  "get schedule/move-preview": (api, p) => api.previewSessionMove(q<SessionMoveInput>(p)),
  "post schedule/move": (api, p, key) =>
    api.moveSession({
      idempotencyKey: key,
      ...body<SessionMoveInput & { acknowledgeWarnings: boolean; expectedVersion: number }>(p),
    }),
  "post schedule/cancel": (api, p, key) =>
    api.cancelSession({ idempotencyKey: key, ...body<SessionCancelInput>(p) }),
  "get schedule/draft-preview": (api, p) => api.previewSessionDraft(q<SessionDraft>(p)),
  "post schedule/sessions": (api, p, key) =>
    api.createSessions({
      idempotencyKey: key,
      ...body<SessionDraft & { acknowledgeWarnings: boolean }>(p),
    }),
  "get schedule/feeds": (api) => api.calendarFeeds(),
  "post schedule/feeds": (api, p, key) =>
    api.createCalendarFeed({ idempotencyKey: key, owner: body<{ owner: FeedOwner }>(p).owner }),
  "post schedule/feeds/revoke": (api, p, key) =>
    api.revokeCalendarFeed({
      idempotencyKey: key,
      feedId: body<{ feedId: Id<"calendarFeed"> }>(p).feedId,
    }),
  "get schedule/sync": (api) => api.calendarSync(),
  "post schedule/sync/connect": (api, p, key) =>
    api.connectCalendar({
      idempotencyKey: key,
      provider: body<{ provider: CalendarProvider }>(p).provider,
      // The provider's consent page sends the browser back to Settings → Calendar here.
      returnTo: "console",
    }),
  "post schedule/sync/disconnect": (api, p, key) =>
    api.disconnectCalendar({
      idempotencyKey: key,
      linkId: body<{ linkId: Id<"calendarLink"> }>(p).linkId,
    }),
  "post schedule/sync/prefs": (api, p, key) =>
    api.setCalendarSyncPrefs({ idempotencyKey: key, ...body<CalendarSyncPrefs>(p) }),
};
