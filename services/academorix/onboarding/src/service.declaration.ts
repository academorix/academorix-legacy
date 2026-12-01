import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the onboarding service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never
 * runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * erasure.ts and api.ts. The sample-load subscription stays written by hand in ./sample (a subscription in a generated file is not registered in an `encore test` process). Literals only. Texts (summary, doc, request, response)
 * are copied character for character from the source they replace: the typed client copies each
 * doc and names each request type, and the catalogue records each request text. `doc: null` is
 * an endpoint with no JSDoc today (adding one would add a comment to the typed client).
 *
 * Every generated endpoint is "member": the ownership rule (`assertAccess`) reads the run row, so
 * it stays inside the transaction, inside the replay, where it is today. The five run writes
 * record no audit line today (`audit: null`) and none is invented; their handlers answer the
 * response itself. `onboardingAnalytics` keeps its two checks, the known journey and then the
 * academy owner / admin, in `prepareAnalytics`, in today's order and with its own error codes.
 *
 * The request types of the five writes are flattened in ./wire with `idempotencyKey` as the LAST
 * member (they said `extends Idem`: a flattened interface with the key first would change the
 * typed client's field order). The topic stays in ./events next to its payload type.
 *
 * Written by hand, listed under handWritten: `startOnboardingRun` (the permission is checked
 * inside the replay, and the transaction is wrapped in retryOnConflict), `onboardingSummary`
 * (four reads, each in its own transaction, run concurrently), `loadOnboardingSample` and
 * `removeOnboardingSample` (a cross-service call and a publish outside the transaction), and the
 * internal summary (the tenant and user come from the body, there is no session).
 */
export const declaration = defineService({
  name: "onboarding",
  summary: `onboarding — spec 045. The journey runs (a member's personal setup, an academy's first run),
their drafts and the "start with sample data" loads. It stores progress only: every setting a
step configures is written by its owner (tenancy, notifications, iam, settings) through the
owner's API with a per-record idempotency key, and the sample data itself is generated and
removed by tenancy's sample engine (\`tenancy.seedSampleTenant\` / \`removeSampleData\`).`,
  middlewares: ["principalGuard", "readOnlyAuthExposed", "readOnlyAuthInternal", "readOnlyGuard"],
  database: {
    name: "onboarding",
    migrations: "./migrations",
    entities: ["JourneyRunRow", "SampleLoadRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `onboarding's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — journey runs and sample loads are operational data. \`requested\` /
\`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "sample-load-requested",
        export: "sampleLoadRequested",
        file: "./modules/onboarding/events/sample-load-requested.event",
      },
    ],
  },
  endpoints: [
    {
      kind: "query",
      name: "onboardingRun",
      doc: null,
      http: { method: "GET", path: "/onboarding/runs/:runId", expose: true, auth: true },
      permission: "member",
      request: "{ runId: string }",
      response: "JourneyRunWire",
      typeImports: [
        { from: "./modules/onboarding/services/wire.service", names: ["JourneyRunWire"] },
      ],
      handler: {
        file: "./modules/onboarding/services/run-handlers.service",
        export: "readRunHandler",
      },
    },
    {
      kind: "action",
      name: "saveOnboardingDraft",
      doc: null,
      http: { method: "PATCH", path: "/onboarding/runs/:runId/draft", expose: true, auth: true },
      permission: "member",
      idempotency: { op: "saveOnboardingDraft:{req.runId}" },
      audit: null,
      prepare: {
        file: "./modules/onboarding/services/run-handlers.service",
        export: "prepareDraft",
      },
      request: "DraftRequest",
      response: "JourneyRunWire",
      typeImports: [
        {
          from: "./modules/onboarding/services/wire.service",
          names: ["DraftRequest", "JourneyRunWire"],
        },
      ],
      handler: {
        file: "./modules/onboarding/services/run-handlers.service",
        export: "saveDraftHandler",
      },
    },
    {
      kind: "action",
      name: "completeOnboardingStep",
      doc: null,
      http: {
        method: "PUT",
        path: "/onboarding/runs/:runId/steps/:stepId/complete",
        expose: true,
        auth: true,
      },
      permission: "member",
      idempotency: { op: "completeOnboardingStep:{req.runId}" },
      audit: null,
      prepare: {
        file: "./modules/onboarding/services/run-handlers.service",
        export: "prepareComplete",
      },
      request: "CompleteRequest",
      response: "JourneyRunWire",
      typeImports: [
        {
          from: "./modules/onboarding/services/wire.service",
          names: ["CompleteRequest", "JourneyRunWire"],
        },
      ],
      handler: {
        file: "./modules/onboarding/services/run-handlers.service",
        export: "completeStepHandler",
      },
    },
    {
      kind: "action",
      name: "skipOnboardingStep",
      doc: null,
      http: {
        method: "PUT",
        path: "/onboarding/runs/:runId/steps/:stepId/skip",
        expose: true,
        auth: true,
      },
      permission: "member",
      idempotency: { op: "skipOnboardingStep:{req.runId}" },
      audit: null,
      request: "StepRequest",
      response: "JourneyRunWire",
      typeImports: [
        {
          from: "./modules/onboarding/services/wire.service",
          names: ["StepRequest", "JourneyRunWire"],
        },
      ],
      handler: {
        file: "./modules/onboarding/services/run-handlers.service",
        export: "skipStepHandler",
      },
    },
    {
      kind: "action",
      name: "finishOnboardingLater",
      doc: null,
      http: {
        method: "PUT",
        path: "/onboarding/runs/:runId/finish-later",
        expose: true,
        auth: true,
      },
      permission: "member",
      idempotency: { op: "finishOnboardingLater:{req.runId}" },
      audit: null,
      request: "RunRequest",
      response: "JourneyRunWire",
      typeImports: [
        {
          from: "./modules/onboarding/services/wire.service",
          names: ["RunRequest", "JourneyRunWire"],
        },
      ],
      handler: {
        file: "./modules/onboarding/services/run-handlers.service",
        export: "finishLaterHandler",
      },
    },
    {
      kind: "action",
      name: "saveOnboardingPosition",
      doc: `Resume on the step left: records \`lastStep\` only. The run's status, steps, answers and draft
never change, and a complete run ignores it. Same ownership as every other run write.`,
      http: { method: "PUT", path: "/onboarding/runs/:runId/position", expose: true, auth: true },
      permission: "member",
      idempotency: { op: "saveOnboardingPosition:{req.runId}" },
      audit: null,
      request: "PositionRequest",
      response: "JourneyRunWire",
      typeImports: [
        {
          from: "./modules/onboarding/services/wire.service",
          names: ["PositionRequest", "JourneyRunWire"],
        },
      ],
      handler: {
        file: "./modules/onboarding/services/run-handlers.service",
        export: "savePositionHandler",
      },
    },
    {
      kind: "query",
      name: "onboardingAnalytics",
      doc: "Counts only, never who: the academy's owner / admin sees where members stop.",
      http: { method: "GET", path: "/onboarding/analytics", expose: true, auth: true },
      permission: "member",
      prepare: {
        file: "./modules/onboarding/services/run-handlers.service",
        export: "prepareAnalytics",
      },
      request: "AnalyticsRequest",
      response: "JourneyFunnelWire",
      typeImports: [
        {
          from: "./modules/onboarding/services/wire.service",
          names: ["AnalyticsRequest", "JourneyFunnelWire"],
        },
      ],
      handler: {
        file: "./modules/onboarding/services/run-handlers.service",
        export: "analyticsHandler",
      },
    },
    {
      kind: "query",
      name: "onboardingSample",
      doc: null,
      http: { method: "GET", path: "/onboarding/sample", expose: true, auth: true },
      permission: "member",
      request: null,
      response: "SampleStateWire",
      typeImports: [
        { from: "./modules/onboarding/actions/sample.action", names: ["SampleStateWire"] },
      ],
      handler: { file: "./modules/onboarding/actions/sample.action", export: "sampleStateHandler" },
      // whether sample data is loaded, and how much: no person in it
      meta: { risk: "L0" },
    },
  ],
  handWritten: {
    endpoints: [
      { export: "startOnboardingRun", file: "./modules/onboarding/actions/start.action" },
      { export: "onboardingSummary", file: "./modules/onboarding/actions/summary.action" },
      { export: "loadOnboardingSample", file: "./modules/onboarding/actions/sample.action" },
      { export: "removeOnboardingSample", file: "./modules/onboarding/actions/sample.action" },
      { export: "internalOnboardingSummary", file: "./modules/onboarding/actions/internal.action" },
    ],
  },
});
