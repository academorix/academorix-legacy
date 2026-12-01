import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the support service: what tools/scripts/gen-service.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. Written by
 * tools/scripts/codemods/to-declaration.mjs; 2 of 119 endpoints are generated, 117 stay by hand.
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
      { export: "operatorAcademyInvites", file: "./academy-invites" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): gate()
      { export: "issueAcademyInvite", file: "./academy-invites" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorFoundingPlaces", file: "./academy-invites" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): gate()
      { export: "revokeAcademyInvite", file: "./academy-invites" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): gate()
      { export: "releaseFoundingOfferPlace", file: "./academy-invites" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "askOperatorAccountMerge", file: "./account-merge" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorAccountMerges", file: "./account-merge" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "decideOperatorAccountMerge", file: "./account-merge" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorTokenRevocationCheck", file: "./ops-revocation-check" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorPauseTokenRevocationCheck", file: "./ops-revocation-check" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorResumeTokenRevocationCheck", file: "./ops-revocation-check" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorTicketAiTriage", file: "./ai-assist" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorAcademyAiHealth", file: "./ai-assist" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorAiSpend", file: "./ai-operator" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorAiFeedback", file: "./ai-operator" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorAiProviderSwitch", file: "./ai-provider-switch" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setOperatorAiProviderSwitch", file: "./ai-provider-switch" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordApiKeyRequest", file: "./api-key-requests" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "apiKeyRequestRetention", file: "./api-key-requests" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only (ACA-2607)
      { export: "requestAppPublic", file: "./app-requests" },
      // the session is read with caller(), which does not need an active academy (ACA-2607)
      { export: "requestApp", file: "./app-requests" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "appRequestMailRetry", file: "./app-requests" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "appRequestRetention", file: "./app-requests" },
      // the session is read with caller(), which does not need an active academy
      { export: "createGrant", file: "./endpoints" },
      // the session is read with caller(), which does not need an active academy
      { export: "listGrants", file: "./endpoints" },
      // the session is read with caller(), which does not need an active academy
      { export: "revokeGrant", file: "./endpoints" },
      // the session is read with caller(), which does not need an active academy
      { export: "grantActivity", file: "./endpoints" },
      // the session is read with caller(), which does not need an active academy
      { export: "supportSession", file: "./endpoints" },
      // the session is read with caller(), which does not need an active academy
      { export: "supportChatIdentity", file: "./chat" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorErasure", file: "./erasure-ops" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "startOperatorErasure", file: "./erasure-ops" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "cancelOperatorErasure", file: "./erasure-ops" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorErasureConfirmation", file: "./erasure-ops" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorRequestFile", file: "./file-requests" },
      // the audit line is not `await recordAudit(a, a.tenantID, { action: "x", ..., idempotencyKey: req.idempotencyKey })` straight after the transaction
      { export: "sendRequestedFile", file: "./file-requests" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorRequestedFile", file: "./file-requests" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "sampleHealth", file: "./health-history" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorHealthHistory", file: "./health-history" },
      // the session is read with caller(), which does not need an active academy
      { export: "help", file: "./help" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "createTicket", file: "./help" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "isOperator", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "impersonationContext", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "beginImpersonatedRequest", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "endImpersonatedRequest", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "addOperator", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "removeOperator", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "operatorCapabilities", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordOperatorAction", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordScheduledOperatorAction", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordOperatorStepUp", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "recordOperatorAccountChange", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "listOperators", file: "./internal" },
      // raw or unauthenticated (auth: false); the generator writes authenticated endpoints only
      { export: "devAddOperator", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "expirySweep", file: "./internal" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "operatorActionCount", file: "./internal" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorMaintenanceJournal", file: "./maintenance-switch" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorMaintenanceSwitch", file: "./maintenance-switch" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorTenant", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorTenantPayments", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "addOperatorNote", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "extendTrial", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "markAcademyLive", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "changeTenantPlan", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setTenantFoundingOffer", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "applyTenantCredit", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "applyTenantCoupon", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "resendOwnerEmail", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setTenantTypeModules", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "requestSupportAccess", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorLeads", file: "./operator-console" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorFlags", file: "./operator-console" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "setGlobalFlag", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setTenantFlag", file: "./operator-console" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorUserFlags", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setUserFlag", file: "./operator-console" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorAnnouncement", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setAnnouncement", file: "./operator-console" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorHealth", file: "./operator-console" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorRecoveryRequests", file: "./operator-recovery" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "decideOperatorRecovery", file: "./operator-recovery" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "notifyRecoveryApprovers", file: "./operator-recovery" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorTenantRequests", file: "./operator-requests" },
      // the session is read with caller(), which does not need an active academy
      { export: "operatorTenants", file: "./operator" },
      // the session is read with caller(), which does not need an active academy
      { export: "operatorSubscriptions", file: "./operator" },
      // the session is read with caller(), which does not need an active academy
      { export: "operatorGrowth", file: "./operator" },
      // the session is read with caller(), which does not need an active academy
      { export: "operatorPayments", file: "./operator" },
      // the session is read with caller(), which does not need an active academy
      { export: "operatorGrants", file: "./operator" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "suspendTenant", file: "./operator" },
      // the handler is not `async (req) => guard(async () => { ... })` with an annotated request and `Promise<...>` response
      { export: "reinstateTenant", file: "./operator" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "holdDunning", file: "./operator" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "resolveCountryReview", file: "./operator" },
      // an api() option the generator does not know (sensitive, bodyLimit, several methods, a computed path or tag): option sensitive
      { export: "enterGrant", file: "./operator" },
      // the session is read with caller(), which does not need an active academy
      { export: "exitSession", file: "./operator" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorTenantAddOns", file: "./ops-add-ons" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith(); operator add-on grant with step-up, added on ACA-2501 after the conversion
      { export: "grantTenantAddOn", file: "./ops-add-ons" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith(); operator add-on end with step-up, added on ACA-2501 after the conversion
      { export: "endTenantAddOn", file: "./ops-add-ons" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorAssistant", file: "./ops-assistant" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "opsBootstrap", file: "./ops-bootstrap" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorJobs", file: "./ops-jobs" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorRetryDeadLetter", file: "./ops-jobs" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor(); the registration kit put-back retry, added on ACA-1912 (follow-up, 30 Nov)
      { export: "operatorRetryKitPutBack", file: "./ops-jobs" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor(); operator copy read, added on ACA-1546 after the conversion
      { export: "operatorNotificationCopy", file: "./ops-notification-copy" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor(); operator copy read, added on ACA-1546 after the conversion
      { export: "operatorNotificationCopyOne", file: "./ops-notification-copy" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith(); operator copy write with step-up, added on ACA-1546 after the conversion
      { export: "saveOperatorNotificationCopyDraft", file: "./ops-notification-copy" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith(); operator copy write with step-up, added on ACA-1546 after the conversion
      { export: "discardOperatorNotificationCopyDraft", file: "./ops-notification-copy" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith(); operator copy write with step-up, added on ACA-1546 after the conversion
      { export: "publishOperatorNotificationCopy", file: "./ops-notification-copy" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith(); operator copy write with step-up, added on ACA-1546 after the conversion
      { export: "withdrawOperatorNotificationCopy", file: "./ops-notification-copy" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorReleases", file: "./ops-platform" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setOperatorRelease", file: "./ops-platform" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorRoster", file: "./ops-platform" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "setOperatorRoster", file: "./ops-platform" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "inviteOperator", file: "./ops-platform" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "removeOperatorRoster", file: "./ops-platform" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "resetOperatorFactor", file: "./ops-platform" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWithAny()
      { export: "operatorFactorResets", file: "./operator-factor-reset" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWithAny()
      { export: "decideOperatorFactorReset", file: "./operator-factor-reset" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorTrail", file: "./ops-platform" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorChangeHistory", file: "./ops-platform" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorLiveReleases", file: "./ops-releases-live" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorStarterPolicies", file: "./ops-starter-policies" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "saveOperatorStarterDraft", file: "./ops-starter-policies" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "discardOperatorStarterDraft", file: "./ops-starter-policies" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "approveOperatorStarterVersion", file: "./ops-starter-policies" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorRequirementsQueue", file: "./requirements" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorRequirement", file: "./requirements" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): gate()
      { export: "operatorDecideRequirement", file: "./requirements" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorSafeguardingLeadConfirmations", file: "./safeguarding-lead-ops" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorConfirmSafeguardingLead", file: "./safeguarding-lead-ops" },
      // the handler ends in a helper call that opens its own transaction (read(a, ...), writeOp(...)) instead of one withTenant: routingOf(...)
      { export: "supportRouting", file: "./routing" },
      // global (no academy owns a prospect): the session is read by a service helper rather than tenantCaller(): gate() (ACA-2636)
      { export: "operatorSalesLeads", file: "./sales-leads" },
      // global (no academy owns a prospect): the session is read by a service helper rather than tenantCaller(): gate() (ACA-2636)
      { export: "createSalesLead", file: "./sales-leads" },
      // global (no academy owns a prospect): the session is read by a service helper rather than tenantCaller(): gate() (ACA-2636)
      { export: "updateSalesLead", file: "./sales-leads" },
      // global (no academy owns a prospect): the session is read by a service helper rather than tenantCaller(): gate() (ACA-2636)
      { export: "deleteSalesLead", file: "./sales-leads" },
      // global (no academy owns a prospect): the session is read by a service helper rather than tenantCaller(): gate() (ACA-2636)
      { export: "inviteSalesLead", file: "./sales-leads" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorStatusNoticePreview", file: "./status-notice" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorStatusNoticeSend", file: "./status-notice" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "testOutbox", file: "./test-outbox" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "clearTestOutbox", file: "./test-outbox" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ensurePreviewOperator", file: "./test-outbox" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "listTickets", file: "./tickets" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "postTicketMessage", file: "./tickets" },
      // a POST/PUT/PATCH/DELETE with no idempotency key and no audit: neither a query nor an action (a POST that is a read stays a POST)
      { export: "closeTicket", file: "./tickets" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorTickets", file: "./tickets" },
      // the first statement is not the session read `const a = tenantCaller()` (a gate or another statement comes first)
      { export: "operatorTicket", file: "./tickets" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorReply", file: "./tickets" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): requireSupportOperator()
      { export: "operatorResolveTicket", file: "./tickets" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorFor()
      { export: "operatorVideoRuns", file: "./video-operator" },
      // the session is read by a service helper (me(), authorize(), ...) rather than tenantCaller(): operatorWith()
      { export: "operatorVideoSamplePurge", file: "./video-operator" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "declareOperatorIncident", file: "./incidents" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "operatorIncident", file: "./incidents" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "operatorIncidents", file: "./incidents" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "postOperatorIncidentUpdate", file: "./incidents" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "setTenantStackingException", file: "./operator-console" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "decideOperatorRecovery", file: "./operator-recovery" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "notifyRecoveryApprovers", file: "./operator-recovery" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "operatorRecoveryRequests", file: "./operator-recovery" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "createOperatorProposal", file: "./proposals" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "moveOperatorProposal", file: "./proposals" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "operatorProposal", file: "./proposals" },
      // hand-written on a branch that landed in train 22d after this service was declared
      { export: "operatorProposals", file: "./proposals" },
    ],
  },
});
