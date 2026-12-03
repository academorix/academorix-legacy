import { defineService } from "../../service-kit/kit/declaration";

/*
 * The declaration of the support service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. This file is the source of
 * truth: edit it, then run `pnpm academorix gen service`; 2 of 127 endpoints are generated, 125 stay by hand.
 *
 * The endpoints in handWritten stay where they are, with the reason each could not be generated.
 */
export const declaration = defineService({
  name: "support",
  summary: `support — consented, audited support access (spec 046): Support Grants (account / academy,
time-boxed, revocable), Impersonation Sessions and every request served in them, the operator
roster, Support Tickets, route help and the support chat provider (none: in-app support only).

It mounts neither \`readOnlyGuard\` (granting support must work while an academy is read-only)
nor \`impersonationGuard\` (an Impersonation Session can never manage support access itself —
refused in code — and the requests it serves are recorded here directly).
It does mount \`humanOnly\`: granting support access is a person's consent act, so an academy
API key (even a write key) can never grant, revoke or open tickets.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "humanOnly",
    "retryAfterHeader",
  ],
  // The app request's public endpoint counts a visitor by the address our Workers forward (ACA-2607).
  edgeProof: true,
  database: {
    name: "support",
    migrations: "./migrations",
    entities: [
      "SupportGrantRow",
      "AccountGrantRow",
      "SupportTicketRow",
      "SupportTicketMessageRow",
      "ImpersonationSessionRow",
      "ImpersonationRequestRow",
      "OperatorRosterRow",
      "OperatorRosterChangeRow",
      "OperatorTenantLogRow",
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  erasure: { mode: "hand" },
  order: ["apiKeyRequests", "getTicket"],
  handWritten: {
    endpoints: [
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      {
        export: "operatorAcademyInvites",
        file: "./modules/support/actions/academy-invites.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): gate()
      { export: "issueAcademyInvite", file: "./modules/support/actions/academy-invites.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      {
        export: "operatorFoundingPlaces",
        file: "./modules/support/actions/academy-invites.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): gate()
      { export: "revokeAcademyInvite", file: "./modules/support/actions/academy-invites.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): gate()
      {
        export: "releaseFoundingOfferPlace",
        file: "./modules/support/actions/academy-invites.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "askOperatorAccountMerge", file: "./modules/support/actions/account-merge" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorAccountMerges", file: "./modules/support/actions/account-merge" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "decideOperatorAccountMerge", file: "./modules/support/actions/account-merge" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "operatorTokenRevocationCheck",
        file: "./modules/support/actions/ops-revocation-check",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "operatorPauseTokenRevocationCheck",
        file: "./modules/support/actions/ops-revocation-check",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "operatorResumeTokenRevocationCheck",
        file: "./modules/support/actions/ops-revocation-check",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorTicketAiTriage", file: "./modules/support/actions/ai-assist.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorAcademyAiHealth", file: "./modules/support/actions/ai-assist.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorAiSpend", file: "./modules/operator_ai/queries/ai-operator.query" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorAiFeedback", file: "./modules/operator_ai/queries/ai-operator.query" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      {
        export: "operatorAiProviderSwitch",
        file: "./modules/support/actions/ai-provider-switch.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "setOperatorAiProviderSwitch",
        file: "./modules/support/actions/ai-provider-switch.action",
      },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordApiKeyRequest", file: "./modules/support/actions/api-key-requests.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "apiKeyRequestRetention",
        file: "./modules/support/actions/api-key-requests.action",
      },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only (ACA-2607)
      { export: "requestAppPublic", file: "./modules/support/actions/app-requests" },
      // the session is read with caller(), which does not need an active academy (ACA-2607)
      { export: "requestApp", file: "./modules/support/actions/app-requests" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "appRequestMailRetry", file: "./modules/support/actions/app-requests" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "appRequestRetention", file: "./modules/support/actions/app-requests" },
      // the session is read with caller(), which does not need an active academy
      { export: "createGrant", file: "./modules/support/actions/endpoints.action" },
      // the session is read with caller(), which does not need an active academy
      { export: "listGrants", file: "./modules/support/actions/endpoints.action" },
      // the session is read with caller(), which does not need an active academy
      { export: "revokeGrant", file: "./modules/support/actions/endpoints.action" },
      // the session is read with caller(), which does not need an active academy
      { export: "grantActivity", file: "./modules/support/actions/endpoints.action" },
      // the session is read with caller(), which does not need an active academy
      { export: "supportSession", file: "./modules/support/actions/endpoints.action" },
      // the session is read with caller(), which does not need an active academy
      { export: "supportChatIdentity", file: "./modules/support/actions/chat.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorErasure", file: "./modules/support/actions/erasure-ops.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "startOperatorErasure", file: "./modules/support/actions/erasure-ops.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "cancelOperatorErasure", file: "./modules/support/actions/erasure-ops.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "operatorErasureConfirmation",
        file: "./modules/support/actions/erasure-ops.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorRequestFile", file: "./modules/support/actions/file-requests.action" },
      // the audit line is not `await recordAudit(a, a.tenantID, { action: "x", ..., idempotencyKey: req.idempotencyKey })` straight after the transaction
      { export: "sendRequestedFile", file: "./modules/support/actions/file-requests.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorRequestedFile", file: "./modules/support/actions/file-requests.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "sampleHealth", file: "./modules/support/actions/health-history.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorHealthHistory", file: "./modules/support/actions/health-history.action" },
      // the session is read with caller(), which does not need an active academy
      { export: "help", file: "./modules/support/actions/help.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "createTicket", file: "./modules/support/actions/help.action" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only (ACA-757)
      { export: "consoleContent", file: "./modules/help_desk/actions/console-content.action" },
      // the session is read with caller(), which does not need an active academy (ACA-757)
      { export: "whatsNew", file: "./modules/help_desk/actions/console-content.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "isOperator", file: "./modules/support_access/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "impersonationContext",
        file: "./modules/support_access/actions/internal.action",
      },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "beginImpersonatedRequest",
        file: "./modules/support_access/actions/internal.action",
      },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "endImpersonatedRequest",
        file: "./modules/support_access/actions/internal.action",
      },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "addOperator", file: "./modules/support_access/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "removeOperator", file: "./modules/support_access/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "operatorCapabilities",
        file: "./modules/support_access/actions/internal.action",
      },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "recordOperatorAction",
        file: "./modules/support_access/actions/internal.action",
      },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "recordScheduledOperatorAction",
        file: "./modules/support_access/actions/internal.action",
      },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordOperatorStepUp", file: "./modules/support_access/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "recordOperatorAccountChange",
        file: "./modules/support_access/actions/internal.action",
      },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "listOperators", file: "./modules/support_access/actions/internal.action" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "devAddOperator", file: "./modules/support_access/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "expirySweep", file: "./modules/support_access/actions/internal.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      {
        export: "operatorActionCount",
        file: "./modules/support_access/actions/internal.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "operatorMaintenanceJournal",
        file: "./modules/support/actions/maintenance-switch",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorMaintenanceSwitch", file: "./modules/support/actions/maintenance-switch" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorTenant", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      {
        export: "operatorTenantPayments",
        file: "./modules/support/actions/operator-console.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "addOperatorNote", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "extendTrial", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "markAcademyLive", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "changeTenantPlan", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "setTenantFoundingOffer",
        file: "./modules/support/actions/operator-console.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "applyTenantCredit", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "applyTenantCoupon", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "resendOwnerEmail", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setTenantTypeModules", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "requestSupportAccess", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorLeads", file: "./modules/support/actions/operator-console.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorFlags", file: "./modules/support/actions/operator-console.action" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "setGlobalFlag", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setTenantFlag", file: "./modules/support/actions/operator-console.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorUserFlags", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setUserFlag", file: "./modules/support/actions/operator-console.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorAnnouncement", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setAnnouncement", file: "./modules/support/actions/operator-console.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorHealth", file: "./modules/support/actions/operator-console.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorRecoveryRequests", file: "./modules/support/actions/operator-recovery" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "decideOperatorRecovery", file: "./modules/support/actions/operator-recovery" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "notifyRecoveryApprovers", file: "./modules/support/actions/operator-recovery" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      {
        export: "operatorTenantRequests",
        file: "./modules/support_access/actions/operator-requests.action",
      },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorSessions", file: "./modules/support_access/actions/ops-sessions.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorSession", file: "./modules/support_access/actions/ops-sessions.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "startOperatorSession",
        file: "./modules/support_access/actions/ops-sessions.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "resumeSupportSession",
        file: "./modules/support_access/actions/ops-sessions.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "exportOperatorSessions",
        file: "./modules/support_access/actions/ops-sessions.action",
      },
      // the session is read with caller(), which does not need an active academy
      { export: "operatorTenants", file: "./modules/support/actions/operator.action" },
      // the session is read with caller(), which does not need an active academy
      { export: "operatorSubscriptions", file: "./modules/support/actions/operator.action" },
      // the session is read with caller(), which does not need an active academy
      { export: "operatorGrowth", file: "./modules/support/actions/operator.action" },
      // the session is read with caller(), which does not need an active academy
      { export: "operatorPayments", file: "./modules/support/actions/operator.action" },
      // the session is read with caller(), which does not need an active academy
      { export: "operatorGrants", file: "./modules/support/actions/operator.action" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "suspendTenant", file: "./modules/support/actions/operator.action" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "reinstateTenant", file: "./modules/support/actions/operator.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "holdDunning", file: "./modules/support/actions/operator.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "resolveCountryReview", file: "./modules/support/actions/operator.action" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "enterGrant", file: "./modules/support/actions/operator.action" },
      // the session is read with caller(), which does not need an active academy
      { export: "exitSession", file: "./modules/support/actions/operator.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorTenantAddOns", file: "./modules/support/actions/ops-add-ons" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith(); operator add-on grant with step-up, added on ACA-2501 after the conversion
      { export: "grantTenantAddOn", file: "./modules/support/actions/ops-add-ons" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith(); operator add-on end with step-up, added on ACA-2501 after the conversion
      { export: "endTenantAddOn", file: "./modules/support/actions/ops-add-ons" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorAssistant", file: "./modules/ops/actions/ops-assistant.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "opsBootstrap", file: "./modules/support_access/actions/ops-bootstrap.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorJobs", file: "./modules/ops_monitoring/actions/ops-jobs.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only; declared on ACA-3951 (gen-service G7 blocked the support service's generation)
      {
        export: "opsPlatformAlert",
        file: "./modules/ops_monitoring/actions/ops-platform-alert.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      {
        export: "operatorRetryDeadLetter",
        file: "./modules/ops_monitoring/actions/ops-jobs.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor(); the registration kit put-back retry, added on ACA-1912 (follow-up, 30 Nov)
      {
        export: "operatorRetryKitPutBack",
        file: "./modules/ops_monitoring/actions/ops-jobs.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor(); operator copy read, added on ACA-1546 after the conversion
      {
        export: "operatorNotificationCopy",
        file: "./modules/ops/actions/ops-notification-copy.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor(); operator copy read, added on ACA-1546 after the conversion
      {
        export: "operatorNotificationCopyOne",
        file: "./modules/ops/actions/ops-notification-copy.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith(); operator copy write with step-up, added on ACA-1546 after the conversion
      {
        export: "saveOperatorNotificationCopyDraft",
        file: "./modules/ops/actions/ops-notification-copy.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith(); operator copy write with step-up, added on ACA-1546 after the conversion
      {
        export: "discardOperatorNotificationCopyDraft",
        file: "./modules/ops/actions/ops-notification-copy.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith(); operator copy write with step-up, added on ACA-1546 after the conversion
      {
        export: "publishOperatorNotificationCopy",
        file: "./modules/ops/actions/ops-notification-copy.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith(); operator copy write with step-up, added on ACA-1546 after the conversion
      {
        export: "withdrawOperatorNotificationCopy",
        file: "./modules/ops/actions/ops-notification-copy.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorReleases", file: "./modules/ops/actions/ops-platform.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setOperatorRelease", file: "./modules/ops/actions/ops-platform.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorRoster", file: "./modules/ops/actions/ops-platform.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setOperatorRoster", file: "./modules/ops/actions/ops-platform.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "inviteOperator", file: "./modules/ops/actions/ops-platform.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "removeOperatorRoster", file: "./modules/ops/actions/ops-platform.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "resetOperatorFactor", file: "./modules/ops/actions/ops-platform.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWithAny()
      { export: "operatorFactorResets", file: "./modules/support/actions/operator-factor-reset" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWithAny()
      {
        export: "decideOperatorFactorReset",
        file: "./modules/support/actions/operator-factor-reset",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorTrail", file: "./modules/ops/actions/ops-platform.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorChangeHistory", file: "./modules/ops/actions/ops-platform.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      {
        export: "operatorLiveReleases",
        file: "./modules/operator_console/actions/ops-releases-live.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      {
        export: "operatorStarterPolicies",
        file: "./modules/ops/actions/ops-starter-policies.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "saveOperatorStarterDraft",
        file: "./modules/ops/actions/ops-starter-policies.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "discardOperatorStarterDraft",
        file: "./modules/ops/actions/ops-starter-policies.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "approveOperatorStarterVersion",
        file: "./modules/ops/actions/ops-starter-policies.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "operatorSafeguardingLeadConfirmations",
        file: "./modules/support/actions/safeguarding-lead-ops",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "operatorConfirmSafeguardingLead",
        file: "./modules/support/actions/safeguarding-lead-ops",
      },
      // the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant: routingOf(...)
      { export: "supportRouting", file: "./modules/support/actions/routing.action" },
      // global (no academy owns a prospect): the session is read by a service helper rather than tenantCaller(): gate() (ACA-2636)
      { export: "operatorSalesLeads", file: "./modules/support/actions/sales-leads" },
      // global (no academy owns a prospect): the session is read by a service helper rather than tenantCaller(): gate() (ACA-2636)
      { export: "createSalesLead", file: "./modules/support/actions/sales-leads" },
      // global (no academy owns a prospect): the session is read by a service helper rather than tenantCaller(): gate() (ACA-2636)
      { export: "updateSalesLead", file: "./modules/support/actions/sales-leads" },
      // global (no academy owns a prospect): the session is read by a service helper rather than tenantCaller(): gate() (ACA-2636)
      { export: "deleteSalesLead", file: "./modules/support/actions/sales-leads" },
      // global (no academy owns a prospect): the session is read by a service helper rather than tenantCaller(): gate() (ACA-2636)
      { export: "inviteSalesLead", file: "./modules/support/actions/sales-leads" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorStatusNoticePreview", file: "./modules/support/actions/status-notice" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorStatusNoticeSend", file: "./modules/support/actions/status-notice" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "testOutbox", file: "./modules/support/actions/test-outbox.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "clearTestOutbox", file: "./modules/support/actions/test-outbox.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ensurePreviewOperator", file: "./modules/support/actions/test-outbox.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "listTickets", file: "./modules/support/actions/tickets.action" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "postTicketMessage", file: "./modules/support/actions/tickets.action" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "closeTicket", file: "./modules/support/actions/tickets.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorTickets", file: "./modules/support/actions/tickets.action" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorTicket", file: "./modules/support/actions/tickets.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorReply", file: "./modules/support/actions/tickets.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorResolveTicket", file: "./modules/support/actions/tickets.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorVideoRuns", file: "./modules/support/actions/video-operator.action" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "operatorVideoSamplePurge",
        file: "./modules/support/actions/video-operator.action",
      },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorDslRotaHealth", file: "./modules/support/actions/dsl-rota-ops" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      {
        export: "operatorClearDslRotaDeadLetters",
        file: "./modules/support/actions/dsl-rota-ops",
      },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "declareOperatorIncident", file: "./modules/support/actions/incidents" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "operatorIncident", file: "./modules/support/actions/incidents" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "operatorIncidents", file: "./modules/support/actions/incidents" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "postOperatorIncidentUpdate", file: "./modules/support/actions/incidents" },
      // hand-written on a branch that landed in train 22d after this service was declared
      {
        export: "setTenantStackingException",
        file: "./modules/support/actions/operator-console.action",
      },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "decideOperatorRecovery", file: "./modules/support/actions/operator-recovery" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "notifyRecoveryApprovers", file: "./modules/support/actions/operator-recovery" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "operatorRecoveryRequests", file: "./modules/support/actions/operator-recovery" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "createOperatorProposal", file: "./modules/support/actions/proposals" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "moveOperatorProposal", file: "./modules/support/actions/proposals" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "operatorProposal", file: "./modules/support/actions/proposals" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "operatorProposals", file: "./modules/support/actions/proposals" },
    ],
  },
});
