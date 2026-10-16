import { recordingFetch, type FetchMatch } from "../../lib/fakes";
import { setCalendarFetchForTests } from "./config";
import { recordedProviders } from "./recorded-providers";

/*
 * Laravel-style calendar fake for `encore test` (`Http::fake()` at the providers' fetch seam):
 * every request to Google Calendar / Microsoft Graph is recorded as `{ method, url, body }` and
 * answered from the recorded payloads (`recordedProviders()`; one-shot overrides via
 * `fixtures.once`, e.g. `invalid_grant` or a 410 Gone sync token). `failNext` makes the next
 * call (or the next matching `match`) reject like a dropped connection.
 *
 *   const calendar = fakeCalendar();
 *   calendar.assertSent({ method: "POST", url: "/calendar/v3/calendars/primary/events" });
 *   afterEach(restoreAllFakes);
 */
export function fakeCalendar() {
  const fixtures = recordedProviders();
  const { fetch, calls } = recordingFetch("calendar", fixtures.fetch);
  setCalendarFetchForTests(fetch);
  return {
    fixtures,
    sent: () => calls.sent(),
    failNext: (reason?: string, match?: FetchMatch) => calls.failNext(reason, match ?? null),
    failWhen: (match: FetchMatch, reason?: string) => calls.failWhen(match, reason),
    assertSent: (m: FetchMatch) => calls.assertSent(m),
    assertNotSent: (m: FetchMatch) => calls.assertNotSent(m),
    assertSentCount: (n: number, m?: FetchMatch) => calls.assertSentCount(n, m),
    assertNothingSent: () => calls.assertNothingSent(),
    restore: () => setCalendarFetchForTests(null),
  };
}
