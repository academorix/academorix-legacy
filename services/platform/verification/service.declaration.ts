// Academorix file contract:
// Purpose: The declaration of the verification service, the one file encore-gen generates the root files from.
// Boundary: what service.declaration declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the verification service: what tools/scripts/gen-service.mjs reads (it never
 * runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * erasure.ts, cron.ts and api.ts. Literals only. Texts (summary, doc, request, response) are
 * copied character for character from the source they replace: the typed client copies each doc
 * and names each request type, and the catalogue records each request text. `doc: null` is an
 * endpoint with no JSDoc today (adding one would add a comment to the typed client).
 *
 * This service has no permission key anywhere: who may do what is a rule on the caller's role
 * (owner / admin), on the row (the subject) or on the roster (operators), checked inside the
 * handler or by the hand-written endpoint. Every generated endpoint is therefore "member".
 * `recordConsent` records no audit line today (`audit: null`) and none is invented; its handler
 * answers the response itself.
 *
 * Written by hand, listed under handWritten (each for the reason in its file's header):
 * openCase and requestCheck (open.ts: a shared two-transaction helper, the answer read after the
 * audit), badges (badges.ts: a cross-service call between the checks and the transaction),
 * createSession (session.ts: two transactions around the provider call), the business (KYB)
 * endpoints (kyb.ts), the reviewer console (review.ts: operator gate, cross-academy reads), the
 * public webhook (webhook.ts: raw) and the internal cron endpoint (retention.ts).
 */
export const declaration = defineService({
  name: "verification",
  summary: `verification — provider-neutral identity verification orchestration (backlog 17, KYC first):
cases, attempts, evidence references (never evidence), consent records, a versioned policy
engine, provider adapters (Didit) and the signed, idempotent provider webhook.

Product-agnostic (placement test). It returns a result; the domain service decides what the
result permits. \`humanOnly\`: starting a check is a person's act, never an API key's.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "humanOnly",
    "suspendedGuard",
  ],
  database: {
    name: "verification",
    migrations: "./migrations",
    entities: [
      "VerificationCaseRow",
      "VerificationAttemptRow",
      "VerificationEvidenceRow",
      "VerificationConsentRow",
      "VerificationReviewRow",
      "VerificationPartyRow",
      "WebhookEventRow",
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  erasure: {
    mode: "standard",
    summary: `verification's part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`,
hard-delete every tenant-owned table — verification cases and the append-only reviews (their
trigger admits the erasure path, migration 4_erasure) are personal data. \`requested\` /
\`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "verification-case-decided",
        export: "caseDecided",
        file: "./src/modules/cases/events/case-decided.event",
      },
    ],
  },
  generated: {
    crons: [
      {
        name: "verification-evidence-retention",
        export: "_evidenceRetention",
        title: "Identity checks: delete provider-held evidence past its retention deadline",
        schedule: "30 3 * * *",
        endpoint: {
          file: "./src/modules/cases/actions/evidence-retention.action",
          export: "evidenceRetentionDaily",
        },
      },
    ],
  },
  order: ["myCases", "getCase", "recordConsent", "appealCase"],
  handWritten: {
    endpoints: [
      { export: "openCase", file: "./open" },
      { export: "requestCheck", file: "./open" },
      { export: "badges", file: "./badges" },
      { export: "createSession", file: "./session" },
      { export: "openBusinessCase", file: "./kyb" },
      { export: "getBusinessCase", file: "./kyb" },
      { export: "addBusinessParty", file: "./kyb" },
      { export: "businessVerified", file: "./kyb" },
      { export: "linkBusinessParty", file: "./kyb" },
      { export: "reviewQueue", file: "./review" },
      { export: "reviewUsage", file: "./review" },
      { export: "reviewCase", file: "./review" },
      { export: "decideCase", file: "./review" },
      { export: "diditWebhook", file: "./webhook" },
      {
        export: "evidenceRetentionDaily",
        file: "./src/modules/cases/actions/evidence-retention.action",
      },
    ],
  },
});
