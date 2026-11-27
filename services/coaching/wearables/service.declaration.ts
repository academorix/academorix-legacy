import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the wearables service: what tools/scripts/gen-service.mjs reads (it never
 * runs this file). Texts (summary, doc, request, response) are copied character for character
 * from the source they replace. Nothing about what is stored, logged, returned or audited
 * changes: tokens, PKCE verifiers, webhook bodies and EPTS aggregates stay where they are, in
 * the hand-written files listed under handWritten and in the handlers that moved.
 *
 * No endpoint has a permission key before the transaction except footbarIntegration: the rule is
 * `requireForAthlete(...)` / `allowedForTeam` on the placement rows, read INSIDE the transaction,
 * so those are `permission: "member"` and the rule stays in the handler. Six reads resolve names
 * from people, identity, tenancy and scheduling AFTER the transaction closes today: that is
 * `finish` on a read (it runs after the transaction, outside it). `fetchEpts` and
 * `disconnectFootbar` publish between the commit and the audit line today: that is
 * `afterCommit`. `edgeProof` is the EdgeWorkerSharedSecret block of encore.service.ts (it names
 * the secret and never a value).
 *
 * Written by hand, listed under handWritten: the three public or raw endpoints, `connectFootbar`
 * (PKCE verifier and keyring seal between two transactions), `confirmFootbarConnect` and
 * `quoteEpts` (POSTs with no idempotency key and no audit), and the five internal ones.
 * `publicLimits` moves verbatim from cache.ts to limits.ts.
 */
export const declaration = defineService({
  name: "wearables",
  summary: `wearables — the Footbar integration: OAuth (PKCE, server-side code exchange), encrypted
tokens with single-flight refresh, the unsigned-webhook intake + re-fetch worker, session
matching and load, suggestion inputs for development, paid EPTS timelines (aggregates only)
and the weekly request-budget meter.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  edgeProof: true,
  database: {
    name: "wearables",
    migrations: "./migrations",
    entities: ["PlacementRow", "ConsentRow", "ConnectionRow", "SessionRow", "EptsRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  erasure: {
    mode: "standard",
    summary: `wearables' part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — Footbar connections (with their OAuth tokens), consents, session
data and the read model are personal data with no carve-out. \`requested\` / \`cancelled\` change
nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "wearable-connection-changed",
        export: "wearableConnectionChanged",
        file: "./src/modules/wearables/events/wearable-events.event",
      },
      {
        name: "wearable-session-imported",
        export: "wearableSessionImported",
        file: "./src/modules/wearables/events/wearable-events.event",
      },
      {
        name: "wearable-cost-incurred",
        export: "wearableCostIncurred",
        file: "./src/modules/wearables/events/wearable-events.event",
      },
      {
        name: "footbar-webhook-received",
        export: "footbarWebhookReceived",
        file: "./src/modules/wearables/events/wearable-events.event",
      },
      {
        name: "epts-job-requested",
        export: "eptsJobRequested",
        file: "./src/modules/wearables/events/wearable-events.event",
      },
    ],
  },
  generated: {
    subscriptions: [
      {
        name: "wearables-placements",
        export: "_enrollments",
        topic: { file: "../../academy/people/events", export: "enrollmentChanged" },
        handler: {
          file: "./src/modules/wearables/listeners/placements-read-model.listener",
          export: "applyEnrollment",
        },
      },
      {
        name: "wearables-rewrite-scope-paths",
        export: "_scopeMoves",
        topic: { file: "../../platform/tenancy/events", export: "scopeChanged" },
        handler: {
          file: "./src/modules/wearables/listeners/placements-read-model.listener",
          export: "rewriteScopePaths",
        }, // the inline arrow, named
      },
      {
        name: "wearables-epts-job",
        export: "_eptsJobs",
        topic: {
          file: "./src/modules/wearables/events/wearable-events.event",
          export: "eptsJobRequested",
        },
        handler: { file: "./epts", export: "handleEptsJob" }, // the inline arrow, named
        retryPolicy: { minBackoff: "30s", maxBackoff: "10m", maxRetries: 20 },
      },
      {
        name: "wearables-webhook-worker",
        export: "_webhookWorker",
        topic: {
          file: "./src/modules/wearables/events/wearable-events.event",
          export: "footbarWebhookReceived",
        },
        handler: {
          file: "./src/modules/wearables/actions/footbar-webhook.action",
          export: "handleWebhookDelivery",
        }, // the inline arrow, named
        retryPolicy: { minBackoff: "30s", maxBackoff: "10m", maxRetries: 5 },
      },
    ],
  },
  endpoints: [
    {
      kind: "query",
      name: "footbarStatus",
      doc: "One athlete's Footbar link as the family / athlete / coach sees it.",
      http: {
        method: "GET",
        path: "/wearables/footbar/status/:athleteId",
        expose: true,
        auth: true,
      },
      permission: "member", // the rule is requireForAthlete(wearables.view) on the placement rows, inside the transaction
      prepare: { file: "./connect", export: "prepareAthleteId" }, // fromPublicId("athlete", ...)
      request: "{ athleteId: string }",
      response: "WearableConnectionViewWire",
      typeImports: [{ from: "./connect", names: ["WearableConnectionViewWire"] }],
      handler: { file: "./connect", export: "footbarStatusHandler" },
      finish: { file: "./connect", export: "finishConnectionView" },
    },
    {
      kind: "query",
      name: "wearableSessions",
      doc: "An athlete's or a team's imported sessions (newest first, at most 100).",
      http: { method: "GET", path: "/wearables/sessions", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./sessions", export: "prepareSessions" }, // "athleteId or teamId is required"
      request: "SessionsQuery",
      response: "{ sessions: WearableSessionRowWire[] }",
      typeImports: [{ from: "./sessions", names: ["SessionsQuery", "WearableSessionRowWire"] }],
      handler: { file: "./sessions", export: "wearableSessionsHandler" },
      finish: { file: "./sessions", export: "finishWearableSessions" },
    },
    {
      kind: "query",
      name: "wearableSession",
      doc: "One session with its metrics and EPTS timeline (if fetched).",
      http: { method: "GET", path: "/wearables/sessions/:id", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./sessions", export: "prepareWearableSessionId" },
      request: "{ id: string }",
      response: "WearableSessionDetailWire",
      typeImports: [{ from: "./sessions", names: ["WearableSessionDetailWire"] }],
      handler: { file: "./sessions", export: "wearableSessionHandler" },
      finish: { file: "./sessions", export: "finishWearableSession" },
    },
    {
      kind: "query",
      name: "teamLoad",
      doc: "Weekly load per rostered athlete of a team (the coach's load report).",
      http: { method: "GET", path: "/wearables/teams/:teamId/load", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./sessions", export: "prepareTeamLoad" }, // fromPublicId + the week window (w, now, since)
      request: "{ teamId: string; weeks?: Query<number> }",
      response: "TeamLoadWire",
      typeImports: [{ from: "./sessions", names: ["TeamLoadWire"] }],
      handler: { file: "./sessions", export: "teamLoadHandler" },
      finish: { file: "./sessions", export: "finishTeamLoad" },
    },
    {
      kind: "query",
      name: "eventLoad",
      doc: "Every imported session matched to one scheduled session / match.",
      http: { method: "GET", path: "/wearables/events/:eventId/load", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./sessions", export: "prepareEventId" },
      request: "{ eventId: string }",
      response: "EventLoadWire",
      typeImports: [{ from: "./sessions", names: ["EventLoadWire"] }],
      handler: { file: "./sessions", export: "eventLoadHandler" },
      finish: { file: "./sessions", export: "finishEventLoad" },
    },
    {
      kind: "query",
      name: "eptsTimeline",
      doc: "The latest timeline for a session (null before any confirmed fetch).",
      http: {
        method: "GET",
        path: "/wearables/epts/timeline/:wearableSessionId",
        expose: true,
        auth: true,
      },
      permission: "member",
      prepare: { file: "./epts", export: "prepareTimelineRequest" },
      request: "{ wearableSessionId: string }",
      response: "{ timeline: EptsTimelineWire | null }",
      typeImports: [{ from: "./epts-view", names: ["EptsTimelineWire"] }],
      handler: { file: "./epts", export: "eptsTimelineHandler" }, // fits the generator as it is today
    },
    {
      kind: "query",
      name: "footbarIntegration",
      doc: "Settings → Integrations → Footbar: connection counts, the weekly meter, webhook health.",
      http: { method: "GET", path: "/wearables/footbar-integration", expose: true, auth: true },
      permission: { key: "settings.tenant.view", scope: null },
      request: null,
      response: "FootbarIntegrationWire",
      typeImports: [{ from: "./integration", names: ["FootbarIntegrationWire"] }],
      handler: { file: "./integration", export: "footbarIntegrationHandler" },
      finish: { file: "./integration", export: "finishFootbarIntegration" },
    },
    {
      kind: "action",
      name: "fetchEpts",
      doc: "Confirm a quote (the cost was shown) and queue the paid fetch. Returns `preparing`.",
      http: { method: "POST", path: "/wearables/epts/fetch", expose: true, auth: true },
      permission: "member", // requireForAthlete(wearables.epts.fetch) inside the transaction, inside the replay
      idempotency: { op: "fetchEpts" },
      audit: { action: "epts_request.confirmed" },
      prepare: { file: "./epts", export: "prepareFetchRequest" },
      afterCommit: { file: "./epts", export: "publishEptsJob" },
      request: "FetchEptsRequest",
      response: "EptsTimelineWire",
      typeImports: [
        { from: "./epts", names: ["FetchEptsRequest"] },
        { from: "./epts-view", names: ["EptsTimelineWire"] },
      ],
      handler: { file: "./epts", export: "fetchEptsHandler" },
    },
    {
      kind: "action",
      name: "disconnectFootbar",
      doc: "Purge the tokens, stop the sync, apply the retention choice.",
      http: { method: "POST", path: "/wearables/footbar/disconnect", expose: true, auth: true },
      permission: "member",
      idempotency: { op: "disconnectFootbar" },
      audit: { action: "wearable_connection.disconnected" },
      prepare: { file: "./connect", export: "prepareDisconnect" },
      afterCommit: { file: "./connect", export: "afterDisconnect" },
      finish: { file: "./connect", export: "finishDisconnect" },
      request: "DisconnectRequest",
      response: "WearableConnectionViewWire",
      typeImports: [
        { from: "./connect", names: ["DisconnectRequest", "WearableConnectionViewWire"] },
      ],
      handler: { file: "./connect", export: "disconnectFootbarHandler" },
    },
  ],
  handWritten: {
    endpoints: [
      { export: "connectFootbar", file: "./connect" },
      { export: "footbarCallback", file: "./connect" },
      { export: "confirmFootbarConnect", file: "./connect" },
      { export: "quoteEpts", file: "./epts" },
      { export: "footbarWebhook", file: "./src/modules/wearables/actions/footbar-webhook.action" },
      { export: "demoCoverage", file: "./demo-data" },
      { export: "seedDemoFootbarSandbox", file: "./demo-data" },
      { export: "purgeAll", file: "./src/modules/wearables/actions/demo-purge.action" },
      { export: "purgeReviewTenant", file: "./src/modules/wearables/actions/demo-purge.action" },
      { export: "purgeSample", file: "./src/modules/wearables/actions/demo-purge.action" },
    ],
  },
});
