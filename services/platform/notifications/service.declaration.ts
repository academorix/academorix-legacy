import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the notifications service: what tools/scripts/gen-service.mjs reads (it never
 * runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * support-recorder.ts and api.ts. Literals only. Texts (doc, input, output) are copied character
 * for character from the source they replace: the typed client copies each doc, and the catalogue
 * records each request text.
 *
 * Twenty-two endpoints are generated, in actions/ and queries/: the inbox (list, counts, mark,
 * act), the member's preferences and push-device registration, the academy defaults and template
 * wording, the audience options, the announcements feed, the delivery log, the caller's background
 * jobs, the email branding preview, short links, and the SMS provider settings. The others stay by
 * hand (handWritten below, with the reason of each): internal endpoints and cron targets, the
 * public webhooks and the redirect, the dev seeds and demo purges, and the writes whose work does
 * not fit one transaction and one audit line.
 *
 * Their handlers are plain functions in inbox.ts, preferences.ts, announcements.ts,
 * delivery-log.ts, copy-api.ts, email-branding.ts, jobs.ts, short-links.ts and sms-api.ts; the
 * wire shapes moved from the old api.ts to wire.ts, its shared helpers to context.ts, and the
 * hand-written endpoints that were in it to endpoints.ts. The order of each generated write is the
 * order it had by hand: the permission, then the input check (prepare), then the replay, then the
 * transaction, then the audit line and finish. An audit that was recorded inside the transaction
 * (the SMS provider settings) is now recorded after the commit, like every generated write.
 * `heartbeats` moved from cache.ts to heartbeats.ts, because cache.ts is generated and holds the
 * idempotency keyspace only. erasure.ts stays by hand: it passes `globalTables` (known_tenants) to
 * `handleTenantErasure`, which the standard erasure file does not. The topics are written in
 * events.ts and the subscriptions and crons beside their handlers; none is generated.
 */
export const declaration = defineService({
  name: "notifications",
  summary: `notifications — turns intents (from events and internal calls) into an inbox row and
per-channel deliveries under \`shouldDeliver\` (preferences, quiet hours, digest, mandatory);
the delivery log with retries; email (Resend), push (Expo), SMS (Unifonic / Twilio),
WhatsApp (Meta Cloud API) with signed delivery webhooks;
announcements with audiences; daily digests.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "notifications",
    migrations: "./migrations",
    entities: [
      "NotificationRow",
      "DeliveryRow",
      "PushDeviceRow",
      "AnnouncementRow",
      "BackgroundJobRow",
    ],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  erasure: { mode: "hand" },
  resources: {
    topics: [
      { name: "delivery-updated", export: "deliveryUpdated", file: "./events" },
      { name: "inbound-keyword", export: "inboundKeyword", file: "./events" },
      { name: "whatsapp-inbound", export: "whatsappInbound", file: "./events" },
      { name: "notifications-workflow-tick", export: "workflowTick", file: "./events" },
      { name: "background-job-resume", export: "backgroundJobResume", file: "./events" },
    ],
  },
  order: [
    "notifications",
    "notificationCounts",
    "markNotifications",
    "actOnNotification",
    "notificationPreferences",
    "updateNotificationPreferences",
    "registerPushDevice",
    "adminNotificationSettings",
    "updateNotificationDefaults",
    "adminAudienceOptions",
    "announcements",
    "adminDeliveryLog",
    "backgroundJobs",
    "templateCopy",
    "saveTemplateCopy",
    "emailBrandingPreview",
    "createShortLink",
    "revokeShortLink",
    "smsProviderConfig",
    "messagingUsage",
  ],
  handWritten: {
    endpoints: [
      // a DELETE that is naturally idempotent: no Idempotency-Key and no audit line, so it is neither a query nor an action, and the token is checked before the session is read
      { export: "unregisterPushDevice", file: "./endpoints" },
      // a POST that is a read: no idempotency key, no audit; it resolves the audience through tenancy, iam and people between its steps
      { export: "previewAudience", file: "./endpoints" },
      // the audience is resolved through three services inside the replay, then the row is written, then the fan-out runs outside the transaction and its count goes into the response before the audit line; the generator has no step after the commit that can change the response
      { export: "sendAnnouncement", file: "./endpoints" },
      // three steps with the transaction closed between them: a read, `dispatchDue` (which opens its own transactions), then a read for the answer
      { export: "retryDelivery", file: "./endpoints" },
      // internal (expose: false) with tags: ["writes-as-caller"]; the generator writes exposed endpoints only
      { export: "emitIntents", file: "./endpoints" },
      // internal (expose: false); called by safety after a failed emergency hand-off
      { export: "deliveredIntents", file: "./endpoints" },
      // internal cron target (expose: false); loops over every academy and writes a heartbeat
      { export: "runDeliveries", file: "./endpoints" },
      // internal cron target (expose: false); loops over every academy
      { export: "runDigests", file: "./endpoints" },
      // a write that opens no transaction around its work (a provider send, and a transaction only on the WhatsApp branch); the generated wrapper always opens one
      { export: "testNotificationChannel", file: "./channel-test" },
      // a write that opens no transaction (it renders and sends one email to the caller); the generated wrapper always opens one
      { export: "sendEmailBrandingTest", file: "./email-branding" },
      // a POST with no idempotency key and no audit line (first read wins, repeats change nothing): neither a query nor an action
      { export: "markAnnouncementRead", file: "./engagement" },
      // internal (expose: false), called by reports; the tenant is a request field it checks itself
      { export: "engagementForReports", file: "./engagement" },
      // internal (expose: false), called by people for a family invite text
      { export: "familyInviteText", file: "./invite-text" },
      // after the transaction it notifies each closed job, publishes the resume event and announces the job, and throws a conflict from the value it read inside: several steps after the commit that the generated wrapper cannot express
      { export: "retryBackgroundJob", file: "./jobs" },
      // internal (expose: false) with tags: ["writes-as-caller"]; the generator writes exposed endpoints only
      { export: "startBackgroundJob", file: "./jobs" },
      // internal (expose: false) with tags: ["writes-as-caller"]; the generator writes exposed endpoints only
      { export: "updateBackgroundJob", file: "./jobs" },
      // internal cron target (expose: false); the jobs sweeper
      { export: "sweepBackgroundJobs", file: "./jobs" },
      // internal cron target (expose: false); the workflow sweeper
      { export: "runWorkflows", file: "./jobs" },
      // the endpoint carries tags: ["operator-system"], which the generator does not know; its scope comes from `workflowScope`, not a permission key
      { export: "workflowRuns", file: "./jobs" },
      // tags: ["operator-system"] (as workflowRuns)
      { export: "workflowRun", file: "./jobs" },
      // tags: ["operator-system"], and its replay is keyed by a tenant that is null for a platform operator
      { export: "cancelWorkflowRun", file: "./jobs" },
      // internal (expose: false), called by marketing
      { export: "syncMarketingConsent", file: "./marketing-bridge" },
      // internal (expose: false), called by marketing
      { export: "deliverMarketing", file: "./marketing-bridge" },
      // internal (expose: false), called by marketing
      { export: "sendMarketingTest", file: "./marketing-bridge" },
      // internal (expose: false), called by the ops console through support
      { export: "opsDeliveryHealth", file: "./ops-health" },
      // internal (expose: false), called by the ops console through support
      { export: "opsJobsView", file: "./ops-health" },
      // internal (expose: false), called by the ops console through support
      { export: "opsRetryDeadLetter", file: "./ops-health" },
      // internal (expose: false), called by the status page
      { export: "jobsHeartbeat", file: "./ops-health" },
      // raw and unauthenticated (api.raw, auth: false): the signature is checked before the body is read
      { export: "sesWebhook", file: "./ses-webhook" },
      // raw and unauthenticated (api.raw, auth: false): the Svix signature is checked before the body is read
      { export: "resendWebhook", file: "./email-webhooks" },
      // raw and unauthenticated (api.raw, auth: false): checked per provider
      { export: "smsWebhook", file: "./webhooks" },
      // raw and unauthenticated (api.raw, auth: false): Meta's subscription handshake
      { export: "whatsappWebhookVerify", file: "./whatsapp" },
      // raw and unauthenticated (api.raw, auth: false): X-Hub-Signature-256 is checked before the body is read
      { export: "whatsappWebhook", file: "./whatsapp" },
      // raw and public by design (api.raw, auth: false): the short-link redirect
      { export: "goRedirect", file: "./short-links" },
      // the endpoint is `sensitive: true` (it keeps the request out of traces), which the generator does not know; the credential values are write-only
      { export: "setSmsProviderCredentials", file: "./sms-api" },
      // audit is recorded inside the transaction (a failed publish rolls the write back); the generator records after commit
      { export: "updateSmsProviderConfig", file: "./sms-api" },
      // audit is recorded inside the transaction (a failed publish rolls the write back); the generator records after commit
      { export: "verifySmsProviderConfig", file: "./sms-api" },
      // internal (expose: false); preview-only test inbox
      { export: "recordTestOutbox", file: "./test-outbox-internal" },
      // internal (expose: false); preview-only test inbox
      { export: "listTestOutbox", file: "./test-outbox-internal" },
      // internal (expose: false); preview-only test inbox
      { export: "clearTestOutbox", file: "./test-outbox-internal" },
      // internal (expose: false), called by identity and other services
      { export: "sendTransactionalEmail", file: "./transactional" },
      // internal (expose: false), called by people and commerce
      { export: "sendFamilyEmail", file: "./transactional" },
      // internal cron target (expose: false)
      { export: "runWhatsAppTemplateSync", file: "./whatsapp-templates" },
      // internal demo-seed endpoint (expose: false)
      { export: "demoCoverage", file: "./demo-data" },
      // internal demo-seed endpoint (expose: false)
      { export: "seedDemoShortLinkScan", file: "./demo-data" },
      // internal demo-purge endpoint (expose: false)
      { export: "purgeAll", file: "./demo-purge" },
      // internal demo-purge endpoint (expose: false)
      { export: "purgeReviewTenant", file: "./demo-purge" },
      // internal demo-purge endpoint (expose: false)
      { export: "purgeSample", file: "./demo-purge" },
      // development seed (auth: false); the generator writes authenticated endpoints only
      { export: "seedCompetition", file: "./dev-seed-competition" },
      // internal demo-seed endpoint (expose: false)
      { export: "seedCompetitionDemo", file: "./dev-seed-competition" },
      // development seed (auth: false); the generator writes authenticated endpoints only
      { export: "seedOps", file: "./dev-seed" },
      // internal demo-seed endpoint (expose: false)
      { export: "seedOpsDemo", file: "./dev-seed" },
    ],
  },
});
