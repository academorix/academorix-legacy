/*
 * The recorded Google Calendar / Microsoft Graph payloads for the tests. They live in
 * recorded-calendar.ts since row 14.25, because a preview environment's sandbox answers from
 * them too (config.ts `calendarFetch`); `fakeCalendar()` (fake-calendar.ts) records and asserts
 * the calls made against them.
 */
export * from "../modules/calendar_sync/functions/recorded-calendar.function";
