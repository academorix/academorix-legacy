import { defineService } from "../../service-kit/kit/declaration";

/*
 * The declaration of the verification service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never
 * runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * erasure.ts, cron.ts and api.ts. Literals only. Texts (summary, doc, request, response) are
 * copied character for character from the source they replace: the typed client copies each doc
 * and names each request type, and the catalogue records each request text. `doc: null` is an
 * endpoint with no JSDoc today (adding one would add a comment to the typed client).
 *
 * Who may do what is a rule on the caller's role (owner / admin), on the row (the subject) or on
 * the roster (operators), checked inside the handler or by the hand-written endpoint. Every
 * generated endpoint is therefore "member". One permission key is named, in a hand-written
 * endpoint: sending a requirement (requirements.ts submitRequirement) also needs
 * `settings.tenant.edit` at the academy's root (ACA-2451).
 * `recordConsent` records no audit line today (`audit: null`) and none is invented; its handler
 * answers the response itself.
 *
 * Written by hand, listed under handWritten (each for the reason in its file's header):
 * openCase and requestCheck (open.ts: a shared two-transaction helper, the answer read after the
 * audit), badges (badges.ts: a cross-service call between the checks and the transaction),
 * createSession (session.ts: two transactions around the provider call), the business (KYB)
 * endpoints (kyb.ts), the reviewer console (review.ts: operator gate, cross-academy reads), the
 * public webhook (webhook.ts: raw), the internal cron endpoint (retention.ts) and the requirement
 * register (requirements.ts, ACA-2444: the review gate, cross-academy reads, signed links and the
 * audited reveal, as review.ts), which since ACA-2586 is the ONE requirements register: register.ts
 * holds its internal endpoints (tenancy's Requirements centre, the go-live gate and the Ops review
 * queue of ACA-2165 read and write through them) and register-kyb.ts mirrors the KYB case into it.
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
      "RequirementRow",
      "RequirementDecisionRow",
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  erasure: {
    mode: "standard",
    summary: `verification's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`,
hard-delete every tenant-owned table — verification cases and the append-only reviews (their
trigger admits the erasure path, migration 4_erasure) are personal data. \`requested\` /
\`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "verification-case-decided",
        export: "caseDecided",
        file: "./modules/cases/events/case-decided.event",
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
          file: "./modules/cases/actions/evidence-retention.action",
          export: "evidenceRetentionDaily",
        },
      },
    ],
  },
  endpoints: [
    {
      kind: "query",
      name: "myCases",
      doc: `\`GET /verification/mine\` (17.6): the caller's own identity checks in the active academy —
what an admin asked of them (staff onboarding, guardian step-up) and their part in the
academy's business check — newest first, so they can consent and start each one.`,
      http: { method: "GET", path: "/verification/mine", expose: true, auth: true },
      permission: "member",
      request: null,
      response: "{ items: VerificationCaseWire[] }",
      typeImports: [
        { from: "./modules/verification/services/wire.service", names: ["VerificationCaseWire"] },
      ],
      handler: { file: "./modules/verification/services/cases.service", export: "myCasesHandler" },
      // the caller's own checks: status, attempts and a reason code, never evidence or provider detail
      meta: { risk: "L0" },
    },
    {
      kind: "query",
      name: "getCase",
      doc: null,
      http: { method: "GET", path: "/verification/cases/:id", expose: true, auth: true },
      permission: "member",
      request: "{ id: string }",
      response: "VerificationCaseWire",
      typeImports: [
        { from: "./modules/verification/services/wire.service", names: ["VerificationCaseWire"] },
      ],
      handler: { file: "./modules/verification/services/cases.service", export: "getCaseHandler" },
      // one check, the caller's own or one an admin asked of someone: another person's status
      meta: { risk: "L1" },
    },
    {
      kind: "action",
      name: "recordConsent",
      doc: null,
      http: { method: "POST", path: "/verification/cases/:id/consent", expose: true, auth: true },
      permission: "member",
      idempotency: { op: "consent:{req.id}" },
      audit: null,
      prepare: {
        file: "./modules/verification/services/cases.service",
        export: "prepareConsent",
        caller: true,
        async: true,
      },
      request: "ConsentRequest",
      response: "VerificationCaseWire",
      typeImports: [
        {
          from: "./modules/verification/services/wire.service",
          names: ["ConsentRequest", "VerificationCaseWire"],
        },
      ],
      handler: {
        file: "./modules/verification/services/cases.service",
        export: "recordConsentHandler",
      },
    },
    {
      kind: "action",
      name: "appealCase",
      doc: `The subject asks a reviewer to look again at a rejection: once per case, within
APPEAL_WINDOW_DAYS. No free text (it would be unreviewed personal data); the case goes back to
\`needs_review\` and into the reviewer queue.`,
      http: { method: "POST", path: "/verification/cases/:id/appeal", expose: true, auth: true },
      permission: "member",
      idempotency: { op: "appeal:{req.id}" },
      audit: { action: "verification_case.appealed" },
      prepare: {
        file: "./modules/verification/services/cases.service",
        export: "authoriseAppeal",
        caller: true,
        async: true,
      },
      request: `{ id: string; idempotencyKey: Header<"Idempotency-Key"> }`,
      response: "VerificationCaseWire",
      typeImports: [
        { from: "./modules/verification/services/wire.service", names: ["VerificationCaseWire"] },
      ],
      handler: {
        file: "./modules/verification/services/cases.service",
        export: "appealCaseHandler",
      },
    },
  ],
  handWritten: {
    endpoints: [
      { export: "openCase", file: "./modules/verification/actions/open.action" },
      { export: "requestCheck", file: "./modules/verification/actions/open.action" },
      { export: "badges", file: "./modules/verification/actions/badges.action" },
      { export: "createSession", file: "./modules/verification/actions/session.action" },
      { export: "openBusinessCase", file: "./modules/verification/actions/kyb.action" },
      { export: "getBusinessCase", file: "./modules/verification/actions/kyb.action" },
      { export: "addBusinessParty", file: "./modules/verification/actions/kyb.action" },
      { export: "businessVerified", file: "./modules/verification/actions/kyb.action" },
      { export: "linkBusinessParty", file: "./modules/verification/actions/kyb.action" },
      { export: "reviewQueue", file: "./modules/verification/actions/review.action" },
      { export: "reviewUsage", file: "./modules/verification/actions/review.action" },
      { export: "reviewCase", file: "./modules/verification/actions/review.action" },
      { export: "decideCase", file: "./modules/verification/actions/review.action" },
      { export: "diditWebhook", file: "./modules/verification/actions/webhook.action" },
      {
        export: "evidenceRetentionDaily",
        file: "./modules/cases/actions/evidence-retention.action",
      },
      { export: "listRequirements", file: "./modules/verification/actions/requirements.action" },
      { export: "submitRequirement", file: "./modules/verification/actions/requirements.action" },
      { export: "requirementQueue", file: "./modules/verification/actions/requirements.action" },
      { export: "requirementReview", file: "./modules/verification/actions/requirements.action" },
      {
        export: "openRequirementDocument",
        file: "./modules/verification/actions/requirements.action",
      },
      { export: "requirementOpenings", file: "./modules/verification/actions/requirements.action" },
      {
        export: "revealRequirementReference",
        file: "./modules/verification/actions/requirements.action",
      },
      {
        export: "decideRequirementReview",
        file: "./modules/verification/actions/requirements.action",
      },
      { export: "askRequirement", file: "./modules/verification/actions/requirements.action" },
      { export: "decidedRequirements", file: "./modules/verification/actions/requirements.action" },
      // ACA-2586, the one register (register.ts): the internal door tenancy reads and writes it through.
      { export: "registerItems", file: "./modules/verification/actions/register" },
      { export: "registerSubmit", file: "./modules/verification/actions/register" },
      { export: "registerDocumentUrl", file: "./modules/verification/actions/register" },
      { export: "opsRegisterQueue", file: "./modules/verification/actions/register" },
      { export: "opsRegisterItem", file: "./modules/verification/actions/register" },
      { export: "opsRegisterDecide", file: "./modules/verification/actions/register" },
      { export: "registerAdopt", file: "./modules/verification/actions/register" },
      { export: "registerLedger", file: "./modules/verification/actions/register" },
    ],
  },
});
