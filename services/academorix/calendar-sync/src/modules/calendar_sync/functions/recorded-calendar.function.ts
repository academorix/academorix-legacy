/*
 * Recorded Google Calendar / Microsoft Graph payloads (shape as documented; values synthetic,
 * tokens obviously fake). The events carry titles on purpose: the tests prove they never reach a
 * table or the busy feed. Used by the tests (`fakeCalendar()`, fake-calendar.ts) and by a preview
 * environment's sandbox (config.ts `calendarFetch`, row 14.25) — never in staging or production,
 * where services/platform/service-kit/provider-mode.ts selects the live providers.
 */

// Relative to today so every block falls inside the sync window (now − 1 day … now + 60 days).
const base = new Date();
const at = (d: number, hh: number) =>
  new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + d, hh));
const day = (d: number, hh: number) => at(d, hh).toISOString();
const date = (d: number) => day(d, 0).slice(0, 10);
/** Graph's wall-time form (UTC requested): no zone suffix, 7 fraction digits. */
const graph = (d: number, hh: number) => `${day(d, hh).slice(0, 19)}.0000000`;
export const GRAPH_BUSY = { start: day(3, 8), end: day(3, 9) };

export const GOOGLE_TOKEN = {
  access_token: "fixture-google-access-1",
  refresh_token: "fixture-google-refresh-1",
  expires_in: 3599,
  token_type: "Bearer",
  scope: "https://www.googleapis.com/auth/calendar.events",
};

export const GOOGLE_EVENTS_FULL = {
  items: [
    {
      id: "g-busy-1",
      status: "confirmed",
      summary: "Dentist appointment",
      start: { dateTime: day(2, 9) },
      end: { dateTime: day(2, 10) },
    },
    {
      id: "g-free-1",
      status: "confirmed",
      transparency: "transparent",
      summary: "Reminder",
      start: { dateTime: day(2, 12) },
      end: { dateTime: day(2, 13) },
    },
    {
      id: "g-allday",
      status: "confirmed",
      summary: "Family trip",
      start: { date: date(5) },
      end: { date: date(6) },
    },
  ],
  nextSyncToken: "fixture-sync-1",
};

export const GOOGLE_EVENTS_DELTA = {
  items: [{ id: "g-allday", status: "cancelled" }],
  nextSyncToken: "fixture-sync-2",
};

export const GOOGLE_GONE = { error: { code: 410, message: "Sync token is no longer valid" } };

export const GOOGLE_WATCH = {
  kind: "api#channel",
  id: "ignored",
  resourceId: "fixture-resource-1",
  expiration: String(Date.now() + 7 * 86_400_000),
};

export const MICROSOFT_TOKEN = {
  access_token: "fixture-graph-access-1",
  refresh_token: "fixture-graph-refresh-1",
  expires_in: 3600,
  token_type: "Bearer",
  scope: "Calendars.ReadWrite",
};

export const GRAPH_DELTA = {
  value: [
    {
      id: "m-busy-1",
      subject: "Parent meeting",
      showAs: "busy",
      isCancelled: false,
      start: { dateTime: graph(3, 8), timeZone: "UTC" },
      end: { dateTime: graph(3, 9), timeZone: "UTC" },
    },
    {
      id: "m-free-1",
      subject: "Lunch",
      showAs: "free",
      isCancelled: false,
      start: { dateTime: graph(3, 12), timeZone: "UTC" },
      end: { dateTime: graph(3, 13), timeZone: "UTC" },
    },
    { id: "m-old", "@removed": { reason: "deleted" } },
  ],
  "@odata.deltaLink":
    "https://graph.microsoft.com/v1.0/me/calendarView/delta?$deltatoken=fixture-delta-1",
};

export const GRAPH_SUBSCRIPTION = {
  id: "fixture-subscription-1",
  resource: "me/events",
  expirationDateTime: new Date(Date.now() + 4200 * 60_000).toISOString(),
};

export const INVALID_GRANT = {
  error: "invalid_grant",
  error_description: "Token has been expired or revoked.",
};

export interface Recorded {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  calls: { method: string; url: string; body: string }[];
  /** Override answers by URL substring (first match wins; consumed once). */
  once: { match: string; respond: () => Response }[];
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

export function recordedProviders(): Recorded {
  const r: Recorded = {
    calls: [],
    once: [],
    fetch: async (input, init) => {
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? init.body : "";
      r.calls.push({ method, url: input, body });
      const i = r.once.findIndex((o) => input.includes(o.match));
      if (i >= 0) return r.once.splice(i, 1)[0]!.respond();
      const u = new URL(input);
      if (u.hostname === "oauth2.googleapis.com") return json(GOOGLE_TOKEN);
      if (u.hostname === "login.microsoftonline.com") return json(MICROSOFT_TOKEN);
      if (u.pathname.endsWith("/events/watch")) return json(GOOGLE_WATCH);
      if (u.pathname.endsWith("/channels/stop")) return new Response(null, { status: 204 });
      if (u.pathname === "/calendar/v3/calendars/primary/events" && method === "GET")
        return json(u.searchParams.get("syncToken") ? GOOGLE_EVENTS_DELTA : GOOGLE_EVENTS_FULL);
      if (u.pathname === "/calendar/v3/calendars/primary/events" && method === "POST")
        return json({ id: "fixture-gevent-1" });
      if (u.pathname.startsWith("/calendar/v3/calendars/primary/events/"))
        return method === "DELETE"
          ? new Response(null, { status: 204 })
          : json({ id: u.pathname.split("/").pop() });
      if (u.pathname.startsWith("/v1.0/me/calendarView/delta")) return json(GRAPH_DELTA);
      if (u.pathname === "/v1.0/subscriptions" && method === "POST")
        return json(GRAPH_SUBSCRIPTION);
      if (u.pathname.startsWith("/v1.0/subscriptions/"))
        return method === "DELETE" ? new Response(null, { status: 204 }) : json(GRAPH_SUBSCRIPTION);
      if (u.pathname === "/v1.0/me/events" && method === "POST")
        return json({ id: "fixture-mevent-1" });
      if (u.pathname.startsWith("/v1.0/me/events/"))
        return method === "DELETE"
          ? new Response(null, { status: 204 })
          : json({ id: u.pathname.split("/").pop() });
      return json({ error: "unexpected" }, 404);
    },
  };
  return r;
}

export const fixtureJson = json;
