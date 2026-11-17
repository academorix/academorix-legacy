import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the calendar-sync service: what tools/scripts/gen-service.mjs reads (it never
 * runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * support-recorder.ts, subscriptions.ts and api.ts. Literals only. Texts (doc, request, response)
 * are copied character for character from the source they replace: the typed client copies each
 * doc, and the catalogue records each request text.
 *
 * Four endpoints are generated (myCalendars, calendarSettings, calendarSync, setCalendarSyncPrefs).
 * The others stay by hand (handWritten below, with the reason of each). erasure.ts stays by hand
 * too: it passes `globalTables` (the OAuth-state and push-channel routing tables) to
 * `handleTenantErasure`, which the standard erasure file does not.
 *
 * The order of the two generated writes is the order they had by hand: no permission (the rule is
 * "the caller's own connection", read in the handler), then the input check, then the replay.
 * `public-limits` (the callback counters) moved from cache.ts to callback.ts, because cache.ts is
 * generated and holds the idempotency keyspace only.
 */
export const declaration = defineService({
  name: "calendar-sync",
  summary: `calendar-sync — staff members' Google / Microsoft calendars: OAuth per user (PKCE, tokens
sealed at rest), push channels / Graph subscriptions with incremental sync tokens (renewed by
a cron), free/busy only (times, never titles) fed to scheduling, and our sessions written into
the coach's calendar. ICS feeds stay in scheduling.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  edgeProof: true,
  database: {
    name: "calendar_sync",
    migrations: "./migrations",
    entities: [
      "CalendarConnectionRow",
      "BusyItemRow",
      "PushedEventRow",
      "StaffLinkRow",
      "CalendarPrefRow",
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  erasure: { mode: "hand" },
  resources: {
    topics: [{ name: "calendar-sync-requested", export: "calendarSyncRequested", file: "./core" }],
  },
  generated: {
    subscriptions: [
      {
        name: "calendar-sync-staff-links",
        export: "_staffLinks",
        topic: { file: "../../platform/tenancy/events", export: "staffChanged" },
        handler: { file: "./staff-links", export: "onStaffChanged" },
      },
    ],
  },
  order: ["myCalendars", "calendarSettings", "calendarSync", "setCalendarSyncPrefs"],
  handWritten: {
    endpoints: [
      // the replay key is built from the validated provider AND the defaulted returnTo (`connectCalendar:google:app`), which `{req.field}` cannot express without changing the key of a retry; a row is created, then a global insert of the OAuth state outside the tenant transaction
      { export: "connectCalendar", file: "./connections" },
      // a POST with no idempotency key and no audit line: it only queues a sync (a write must be idempotent to be generated)
      { export: "syncCalendarNow", file: "./connections" },
      // `disconnectCore` is three steps around a call to the provider (read, close the channel, write), then the busy withdrawal and the audit; it is tested directly with a sink and an audit callback, and one generated transaction cannot hold the provider call
      { export: "disconnectCalendar", file: "./connections" },
      // raw and unauthenticated (auth: false, sensitive): the provider redirects the browser here; the generator writes typed, authenticated endpoints only
      { export: "googleCallback", file: "./callback" },
      // same as googleCallback
      { export: "microsoftCallback", file: "./callback" },
      // raw and unauthenticated (auth: false): the provider's push notification, checked by channel token
      { export: "googleNotify", file: "./workers" },
      // same as googleNotify
      { export: "microsoftNotify", file: "./workers" },
      // internal (expose: false), called by the cron `calendar-sync-renew-channels`; the generator writes exposed endpoints only
      { export: "renewCalendarChannels", file: "./workers" },
      // internal (expose: false), demo environments only
      { export: "demoCoverage", file: "./demo-data" },
      // internal (expose: false), demo environments only
      { export: "seedDemoCalendar", file: "./demo-data" },
      // internal (expose: false), the demo reset
      { export: "purgeAll", file: "./demo-purge" },
      // internal (expose: false), the App Store review academy refresh
      { export: "purgeReviewTenant", file: "./demo-purge" },
      // internal (expose: false), "Remove sample data"
      { export: "purgeSample", file: "./demo-purge" },
    ],
  },
});
