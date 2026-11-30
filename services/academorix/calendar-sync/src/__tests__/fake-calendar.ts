import { fakeRecorder } from "@academorix/backend-kit/fake-recorder";

import {
  setCalendarFetchForTests,
  type Provider,
} from "../modules/calendar_sync/services/config.service";
import {
  fixtureJson,
  recordedProviders,
} from "../modules/calendar_sync/functions/recorded-calendar.function";

/*
 * Google Calendar / Microsoft Graph fake for `encore test` (provider-fakes brief, row 14.25):
 * every provider call (token exchange / refresh, event reads, watch / subscription, pushed
 * events) is recorded and answered from the recorded payloads (test-recordings.ts). A scripted
 * failure answers the provider's error shape with its HTTP status — `{ error: "invalid_grant" }`
 * on 400 makes the next refresh fail exactly like a revoked grant; 410 drops the sync token.
 * Usage:
 *   const cal = fakeCalendar();
 *   cal.failNext({ status: 410, error: "gone" }, { provider: "google", path: "/events" });
 *   …
 *   cal.assertSent({ provider: "microsoft", method: "POST", path: "/v1.0/me/events" });
 *   afterEach(cal.restore);
 */

export interface CalendarCall {
  provider: Provider;
  method: string;
  /** The URL path (`/calendar/v3/calendars/primary/events`, `/v1.0/subscriptions` …). */
  path: string;
  /** The URL's query string, without `?`. */
  query: string;
  /** The request body as sent (form or JSON). */
  body: string;
}

export interface CalendarMatch {
  provider?: Provider;
  method?: string;
  /** Substring of the path. */
  path?: string;
  /** Substring of the request body (`grant_type=refresh_token`, an event title …). */
  body?: string;
}

/** The provider's answer for a scripted failure. */
export interface CalendarFailure {
  status: number;
  /** The provider's error code (`invalid_grant`, `rateLimitExceeded`, `gone` …). */
  error: string;
}

const GOOGLE_HOSTS = new Set([
  "oauth2.googleapis.com",
  "www.googleapis.com",
  "accounts.google.com",
]);

export const providerOfHost = (host: string): Provider =>
  GOOGLE_HOSTS.has(host) ? "google" : "microsoft";

const matches = (c: CalendarCall, m: CalendarMatch) =>
  (m.provider === undefined || c.provider === m.provider) &&
  (m.method === undefined || c.method === m.method.toUpperCase()) &&
  (m.path === undefined || c.path.includes(m.path)) &&
  (m.body === undefined || c.body.includes(m.body));

export function fakeCalendar() {
  const rec = fakeRecorder<CalendarCall, CalendarMatch, CalendarFailure>("calendar call", matches);
  const recorded = recordedProviders();
  setCalendarFetchForTests(async (input, init) => {
    const u = new URL(input);
    const call: CalendarCall = {
      provider: providerOfHost(u.hostname),
      method: (init?.method ?? "GET").toUpperCase(),
      path: u.pathname,
      query: u.search.replace(/^\?/, ""),
      body: typeof init?.body === "string" ? init.body : "",
    };
    const f = rec.takeFailure(call);
    if (f) return fixtureJson({ error: f.error }, f.status);
    rec.record(call);
    return recorded.fetch(input, init);
  });
  return {
    ...rec.api,
    /** The recorded calls of one provider, in call order. */
    calls: (provider?: Provider) =>
      rec.api.sent().filter((c) => provider === undefined || c.provider === provider),
    /** One-off answers by URL substring (consumed once), for payloads the recordings lack. */
    once: recorded.once,
    restore: () => setCalendarFetchForTests(null),
  };
}
