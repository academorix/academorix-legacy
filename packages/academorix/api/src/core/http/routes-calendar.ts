/**
 * Calendar routes — staff two-way sync (`services/academorix/operations/calendar-sync`: Google / Microsoft) and the
 * public ICS feed (`services/academorix/operations/scheduling`, with the feeds it already serves).
 *
 * Not one-to-one with the contract, and on purpose:
 *   - `connectCalendar` is a real OAuth round trip: the endpoint answers the provider's authorize
 *     URL (PKCE), the browser / app opens it, and the callback (`/integrations/calendar/…`)
 *     finishes the connection. The contract's answer is the state, so the URL rides on it as
 *     `authorizeUrl` and the screen navigates (the fixture "completes" the grant at once).
 *   - a link is switched / disconnected by id (`links[].id`); the endpoints key a caller's own
 *     connection by provider — the route resolves the id from the state and refuses a link that
 *     isn't the caller's (`mine`), exactly like the fixture does for a non-manager.
 */
import type { AcademorixClient } from "../client";
import { ApiError } from "../errors";
import type { CalendarSyncState } from "../academy/scheduling";
import type { HttpRoute, RouteContext } from "./routes";

/** Wire → contract: the wire widens branded ids to string (see routes.ts `wire`). */
const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

type Routes = { [K in keyof AcademorixClient]?: HttpRoute<K> };

/** The state without the wire-only `mine` marker. */
async function state(c: RouteContext): Promise<{
  state: CalendarSyncState;
  mine: ReadonlySet<string>;
}> {
  const w = await c.enc.calendar_sync.calendarSync();
  return {
    state: await wire<CalendarSyncState>({
      links: w.links.map((l) => ({
        id: l.id,
        staffId: l.staffId,
        staffName: l.staffName,
        provider: l.provider,
        status: l.status,
        accountHint: l.accountHint,
        connectedAt: l.connectedAt,
        lastSyncedAt: l.lastSyncedAt,
        pushSessions: l.pushSessions,
        readFreeBusy: l.readFreeBusy,
        channelExpiresAt: l.channelExpiresAt,
        error: l.error,
      })),
      overlayEnabled: w.overlayEnabled,
      canConnect: w.canConnect,
      providers: w.providers,
    }),
    mine: new Set(w.links.filter((l) => l.mine).map((l) => l.id)),
  };
}

export const CALENDAR_ROUTES: Routes = {
  calendarSync: {
    service: "calendar-sync",
    endpoint: "GET /calendar-sync",
    impl: (c) => async () => (await state(c)).state,
  },

  connectCalendar: {
    service: "calendar-sync",
    endpoint: "POST /calendar-sync/connect",
    impl: (c) => async (input) => {
      const r = await c.enc.calendar_sync.connectCalendar({
        idempotencyKey: input.idempotencyKey,
        provider: input.provider,
        ...(input.returnTo ? { returnTo: input.returnTo } : {}),
      });
      return { ...(await state(c)).state, authorizeUrl: r.authorizeUrl };
    },
  },

  disconnectCalendar: {
    service: "calendar-sync",
    endpoint: "POST /calendar-sync/disconnect",
    impl: (c) => async (input) => {
      const { state: s, mine } = await state(c);
      const link = s.links.find((l) => l.id === input.linkId);
      if (!link || !mine.has(link.id)) throw new ApiError("not_found", "Calendar link not found");
      await c.enc.calendar_sync.disconnectCalendar({
        idempotencyKey: input.idempotencyKey,
        provider: link.provider,
      });
      return (await state(c)).state;
    },
  },

  setCalendarSyncPrefs: {
    service: "calendar-sync",
    endpoint: "PUT /calendar-sync/preferences",
    impl: (c) => async (input) => {
      await c.enc.calendar_sync.setCalendarSyncPrefs({
        idempotencyKey: input.idempotencyKey,
        overlayEnabled: input.overlayEnabled,
        linkId: input.linkId,
        pushSessions: input.pushSessions,
        readFreeBusy: input.readFreeBusy,
      });
      return (await state(c)).state;
    },
  },

  // Public by design: no session, the token in the path is the credential. Served by
  // scheduling (it owns the feeds); the answer is text/calendar, any miss a 404.
  calendarFeedIcs: {
    service: "scheduling",
    endpoint: "GET /feeds/:feedId/:token.ics",
    impl: (c) => async (input) => {
      const res = await c.enc.scheduling.calendarFeedIcs("GET", input.feedId, `${input.token}.ics`);
      return res.text();
    },
  },
};
