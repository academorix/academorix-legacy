// Academorix file contract:
// Purpose: The declaration of the wearables service, the one file encore-gen generates the root files from.
// Boundary: what service.declaration declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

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
      {
        // The first-use family consent withdrawn (27 Nov 2026): pause the link, delete its tokens.
        name: "wearables-family-consent",
        export: "_familyConsent",
        topic: { file: "../../care/safety/events", export: "consentChanged" },
        handler: {
          file: "./src/modules/wearables/listeners/family-withdrawal.listener",
          export: "handleFamilyConsentChanged",
        },
      },
    ],
  },
  order: [
    "footbarStatus",
    "wearableSessions",
    "wearableSession",
    "teamLoad",
    "eventLoad",
    "eptsTimeline",
    "footbarIntegration",
    "fetchEpts",
    "disconnectFootbar",
  ],
  handWritten: {
    endpoints: [
      { export: "connectFootbar", file: "./connect" },
      { export: "footbarCallback", file: "./connect" },
      { export: "confirmFootbarConnect", file: "./connect" },
      { export: "quoteEpts", file: "./epts" },
      { export: "footbarWebhook", file: "./src/modules/wearables/actions/footbar-webhook.action" },
      // raw, unauthenticated: the webhook with its token in the query (trace leak f2)
      {
        export: "footbarWebhookByQuery",
        file: "./src/modules/wearables/actions/footbar-webhook.action",
      },
      { export: "demoCoverage", file: "./demo-data" },
      { export: "seedDemoFootbarSandbox", file: "./demo-data" },
      { export: "purgeAll", file: "./src/modules/wearables/actions/demo-purge.action" },
      { export: "purgeReviewTenant", file: "./src/modules/wearables/actions/demo-purge.action" },
      { export: "purgeSample", file: "./src/modules/wearables/actions/demo-purge.action" },
      { export: "wearableAssistantFacts", file: "./assistant-facts" },
    ],
  },
});
