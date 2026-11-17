// Academorix file contract:
// Purpose: The declaration of the onboarding service, the one file encore-gen generates the root files from.
// Boundary: what service.declaration declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the onboarding service: what tools/scripts/gen-service.mjs reads (it never
 * runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * erasure.ts, subscriptions.ts and api.ts. Literals only. Texts (summary, doc, request, response)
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
    summary: `onboarding's part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — journey runs and sample loads are operational data. \`requested\` /
\`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "sample-load-requested",
        export: "sampleLoadRequested",
        file: "./src/modules/onboarding/events/sample-load-requested.event",
      },
    ],
  },
  generated: {
    subscriptions: [
      {
        name: "onboarding-sample-load",
        export: "_sampleLoadWorker",
        topic: {
          file: "./src/modules/onboarding/events/sample-load-requested.event",
          export: "sampleLoadRequested",
        },
        handler: { file: "./sample", export: "runSampleLoad" },
        ackDeadline: "10m",
        retryPolicy: { maxRetries: 0 },
      },
    ],
  },
  order: [
    "onboardingRun",
    "saveOnboardingDraft",
    "completeOnboardingStep",
    "skipOnboardingStep",
    "finishOnboardingLater",
    "saveOnboardingPosition",
    "onboardingAnalytics",
    "onboardingSample",
  ],
  handWritten: {
    endpoints: [
      { export: "startOnboardingRun", file: "./start" },
      { export: "onboardingSummary", file: "./summary" },
      { export: "loadOnboardingSample", file: "./sample" },
      { export: "removeOnboardingSample", file: "./sample" },
      { export: "internalOnboardingSummary", file: "./internal" },
    ],
  },
});
