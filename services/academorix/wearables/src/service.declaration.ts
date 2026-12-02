// Academorix file contract:
// Purpose: The declaration of the wearables service, the one file encore-gen generates the root files from.
// Boundary: what service.declaration declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the wearables service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never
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
    summary: `wearables' part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — Footbar connections (with their OAuth tokens), consents, session
data and the read model are personal data with no carve-out. \`requested\` / \`cancelled\` change
nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "wearable-connection-changed",
        export: "wearableConnectionChanged",
        file: "./modules/wearables/events/wearable-events.event",
      },
      {
        name: "wearable-session-imported",
        export: "wearableSessionImported",
        file: "./modules/wearables/events/wearable-events.event",
      },
      {
        name: "wearable-cost-incurred",
        export: "wearableCostIncurred",
        file: "./modules/wearables/events/wearable-events.event",
      },
      {
        name: "footbar-webhook-received",
        export: "footbarWebhookReceived",
        file: "./modules/wearables/events/wearable-events.event",
      },
      {
        name: "epts-job-requested",
        export: "eptsJobRequested",
        file: "./modules/wearables/events/wearable-events.event",
      },
    ],
  },
  generated: {
    subscriptions: [
      {
        name: "wearables-placements",
        export: "_enrollments",
        topic: { file: "../../people/src/infra/topics", export: "enrollmentChanged" },
        handler: {
          file: "./modules/wearables/listeners/placements-read-model.listener",
          export: "applyEnrollment",
        },
      },
      {
        name: "wearables-rewrite-scope-paths",
        export: "_scopeMoves",
        topic: { file: "../../../platform/tenancy/src/infra/topics", export: "scopeChanged" },
        handler: {
          file: "./modules/wearables/listeners/placements-read-model.listener",
          export: "rewriteScopePaths",
        }, // the inline arrow, named
      },
      {
        name: "wearables-epts-job",
        export: "_eptsJobs",
        topic: {
          file: "./modules/wearables/events/wearable-events.event",
          export: "eptsJobRequested",
        },
        handler: { file: "./modules/wearables/actions/epts.action", export: "handleEptsJob" }, // the inline arrow, named
        retryPolicy: { minBackoff: "30s", maxBackoff: "10m", maxRetries: 20 },
      },
      {
        name: "wearables-webhook-worker",
        export: "_webhookWorker",
        topic: {
          file: "./modules/wearables/events/wearable-events.event",
          export: "footbarWebhookReceived",
        },
        handler: {
          file: "./modules/wearables/actions/footbar-webhook.action",
          export: "handleWebhookDelivery",
        }, // the inline arrow, named
        retryPolicy: { minBackoff: "30s", maxBackoff: "10m", maxRetries: 5 },
      },
      {
        // The first-use family consent withdrawn (27 Nov 2026): pause the link, delete its tokens.
        name: "wearables-family-consent",
        export: "_familyConsent",
        topic: { file: "../../../care/safety/src/infra/topics", export: "consentChanged" },
        handler: {
          file: "./modules/wearables/listeners/family-withdrawal.listener",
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
      { export: "connectFootbar", file: "./modules/wearables/actions/connect.action" },
      { export: "footbarCallback", file: "./modules/wearables/actions/connect.action" },
      { export: "confirmFootbarConnect", file: "./modules/wearables/actions/connect.action" },
      { export: "quoteEpts", file: "./modules/wearables/actions/epts.action" },
      { export: "footbarWebhook", file: "./modules/wearables/actions/footbar-webhook.action" },
      // raw, unauthenticated: the webhook with its token in the query (trace leak f2)
      {
        export: "footbarWebhookByQuery",
        file: "./modules/wearables/actions/footbar-webhook.action",
      },
      // internal (expose: false), the cron target of wearables-webhook-reconcile (ACA-2983); the generator writes exposed endpoints only
      {
        export: "reconcileFootbarWebhooks",
        file: "./modules/wearables/actions/webhook-reconcile.action",
      },
      { export: "demoCoverage", file: "./database/seeders/demo-data.seeder" },
      { export: "seedDemoFootbarSandbox", file: "./database/seeders/demo-data.seeder" },
      { export: "purgeAll", file: "./modules/wearables/actions/demo-purge.action" },
      { export: "purgeReviewTenant", file: "./modules/wearables/actions/demo-purge.action" },
      { export: "purgeSample", file: "./modules/wearables/actions/demo-purge.action" },
      {
        export: "wearableAssistantFacts",
        file: "./modules/wearables/actions/assistant-facts.action",
      },
    ],
  },
});
