# Crons on production-selfhost (ACA-3137 part B, point 8)

Status (2 Dec): **the CTO said yes to the gateway design in section 4**, with the key as option (a)
(the Encore secret `CronGatewayKey`) and the self-host marker of the follow-up ruling (option 1):
the gateway dispatches only when the app runs with `ACADEMORIX_SELFHOST=1` **and** the key matches.
The gateway endpoint itself is built in its own lane in `services/platform/cron-gateway` (its
README is the contract). This folder changes no service code; it adds the scheduler side: the
container (`scheduler/`), its generated crontab (`scripts/scheduler-crontab.mjs`), the host wiring
(`src/app-stack.ts` `schedulerUp`, and the app container's `-e ACADEMORIX_SELFHOST=1` from
`SELFHOST_MARKER` in `src/config.ts`) and the tunnel's 404 rule
(`cloudflare/tunnel-ingress.production.json`). Staging-selfhost uses the same design through
compose (`CRONS.md`).

## 1. The answer

**No. As the code stands, an in-VPC scheduler cannot call the cron endpoints, with or without a
service-to-service header.** It needs one small code change: a single authenticated cron gateway
endpoint in one service, which dispatches by cron name (section 4). None of the 168 cron
endpoints needs an edit.

Why:

1. **Encore Cloud runs the crons. A self-hosted image does not.** The Encore self-host docs
   (`/docs/ts/self-host/build`, read on 2 Dec through the Encore MCP) say: _"The image runs your
   services, but it doesn't run database migrations or trigger cron jobs … Call each cron job's
   endpoint on its schedule from your own scheduler … **Private endpoints can't be called from
   outside your app, so the endpoint must be public and require authentication**; ensure that your
   scheduler sends the required authentication data."_
2. **Every cron endpoint is private.** All 168 endpoints are `api({...})` with no `expose`, so they
   default to `expose: false`. None sets `auth: true`. The docs (`/docs/ts/primitives/defining-apis`)
   say a private API _"can only be called from other services in your app and via cron jobs"_. The
   image's gateway on `PORT` routes only exposed endpoints.
3. **The infra-config `auth` key does not open them.** `"auth": [{"type": "key", ...}]`
   (`/docs/ts/self-host/configure-infra` §3) is how separately deployed Encore processes
   authenticate their calls to each other. The docs describe no format for an outside caller. A
   scheduler that built Encore's internal signed call by hand would depend on undocumented runtime
   internals, and any Encore upgrade could break it without warning. **Rejected.** In our
   deployment, all services run in one image, so their calls to each other stay in one process.
4. **Making the 168 endpoints public** (`expose: true` plus auth on each) would mean 168 edits and
   168 new public paths on Encore Cloud production too. **Rejected.**

## 2. Counts

- **168 cron jobs** in 40 services. The brief said about 116; the number has grown since.
- **102 run on an interval:**

  | Interval  | Jobs |
  | --------- | ---: |
  | every 1m  |   18 |
  | every 2m  |    2 |
  | every 5m  |   19 |
  | every 10m |    7 |
  | every 15m |   12 |
  | every 1h  |   30 |
  | every 6h  |    2 |
  | every 24h |   12 |

- **66 use a cron expression.** All times are UTC.
- **Every endpoint takes no request parameters.** Encore requires that of a cron endpoint, which
  makes dispatch by name trivial.
- **Every endpoint is private and none requires auth.** Encore Cloud calls them as internal calls
  with no auth data. The gateway in section 4 calls them the same way, so each service's
  middlewares see exactly what they see today.

The source of truth is `infra/selfhost/src/generated/encore-resources.json`, written by
`node infra/selfhost/scripts/encore-resources.mjs`. Run it with `--check` to catch drift. The
support ops console keeps its own copy in
`services/platform/support/src/modules/ops_monitoring/functions/cron-catalogue.function.ts`. Path is
the endpoint's own `path`, or Encore's default `/<service>.<endpoint>` when it has none. Every
method is `POST`.

## 3. The full cron list

| # | Cron | Schedule (UTC) | Service | Endpoint | Path |
| --: | --- | --- | --- | --- | --- |
| 1 | `ai-usage-retention` | `55 3 * * *` | ai | `foldOldUsageDaily` | `/internal/ai/usage/fold-daily` |
| 2 | `ai-video-reservation-expiry` | `every 1h` | ai | `expireVideoReservationsAll` | `/internal/ai/video/expire-reservations` |
| 3 | `assistant-approval-set-sweep` | `every 1h` | assistant | `sweepApprovalSetsHourly` | `/internal/assistant/approvals/sweep-hourly` |
| 4 | `assistant-brief-run-retention` | `56 3 * * *` | assistant | `purgeOldBriefRunsDaily` | `/internal/assistant/brief/purge-daily` |
| 5 | `assistant-channel-link-expiry` | `44 3 * * *` | assistant | `purgeChannelLinksDaily` | `/internal/assistant/channel-links/purge-daily` |
| 6 | `assistant-coach-brief` | `0 4 * * *` | assistant | `runCoachBriefDaily` | `/internal/assistant/workflows/coach-brief-daily` |
| 7 | `assistant-connector-expiry` | `40 3 * * *` | assistant | `purgeConnectorGrantsDaily` | `/internal/assistant/connectors/purge-daily` |
| 8 | `assistant-draft-retention` | `45 3 * * *` | assistant | `purgeOldDraftsDaily` | `/internal/assistant/drafts/purge-daily` |
| 9 | `assistant-family-weekly` | `0 15 * * 0` | assistant | `runFamilyWeekly` | `/internal/assistant/workflows/family-weekly` |
| 10 | `assistant-match-report-retention` | `57 3 * * *` | assistant | `purgeOldMatchReportsDaily` | `/internal/assistant/match-reports/purge-daily` |
| 11 | `assistant-morning-brief` | `every 15m` | assistant | `runMorningBriefsQuarterly` | `/internal/assistant/brief/run-due` |
| 12 | `assistant-outside-approval-sweep` | `17 * * * *` | assistant | `sweepOutsideApprovalsHourly` | `/internal/assistant/approvals/requests/sweep` |
| 13 | `assistant-prompt-retention` | `50 3 * * *` | assistant | `purgeOldPromptsDaily` | `/internal/assistant/prompts/purge-daily` |
| 14 | `assistant-story-draft-retention` | `59 3 * * *` | assistant | `purgeOldStoryDraftsDaily` | `/internal/assistant/stories/purge-daily` |
| 15 | `assistant-thread-retention` | `55 3 * * *` | assistant | `purgeOldThreadsDaily` | `/internal/assistant/threads/purge-daily` |
| 16 | `assistant-workflow-run-retention` | `58 3 * * *` | assistant | `purgeOldWorkflowRunsDaily` | `/internal/assistant/workflows/purge-daily` |
| 17 | `attendance-outbox-relay` | `every 1m` | attendance | `relayAttendanceOutbox` | `/internal/attendance/relay-outbox` |
| 18 | `audit-retention-sweep` | `every 24h` | audit | `retentionSweep` | `/internal/audit/retention/sweep` |
| 19 | `calendar-sync-renew-channels` | `every 1h` | calendar-sync | `renewCalendarChannels` | `/internal/calendar-sync/renew-channels` |
| 20 | `commerce-credit-expiry` | `15 0 * * *` | commerce | `creditExpiryDaily` | `/internal/commerce/credit-expiry/daily` |
| 21 | `commerce-dunning` | `0 5 * * *` | commerce | `dunningDaily` | `/internal/commerce/dunning/daily` |
| 22 | `commerce-funding-holds` | `every 1m` | commerce | `sweepFundingHolds` | `/internal/commerce/funding/sweep-holds` |
| 23 | `commerce-fx-backfill` | `40 4 * * *` | commerce | `fxBackfillDaily` | `/internal/commerce/fx-backfill/daily` |
| 24 | `commerce-guest-contacts-purge` | `40 1 * * *` | commerce | `purgeGuestContacts` | `/internal/commerce/guest-contacts/purge` |
| 25 | `commerce-job-inputs-sweep` | `every 1h` | commerce | `sweepCommerceJobInputs` | `/internal/commerce/job-inputs/sweep` |
| 26 | `commerce-outbox-relay` | `every 1m` | commerce | `relayOutbox` | `/internal/commerce/relay-outbox` |
| 27 | `commerce-reconcile` | `30 4 * * *` | commerce | `reconcileDaily` | `/internal/commerce/reconcile/daily` |
| 28 | `commerce-retention-sweep` | `every 24h` | commerce | `retentionSweep` | `/internal/commerce/retention/sweep` |
| 29 | `commerce-settings-move` | `17 * * * *` | commerce | `moveSettingsToRegistry` | `/internal/commerce/settings/move-all` |
| 30 | `commerce-unit-expiry` | `20 0 * * *` | commerce | `unitExpiryDaily` | `/internal/commerce/unit-expiry/daily` |
| 31 | `commerce-unresolved-reservations` | `every 1h` | commerce | `sweepUnresolvedReservations` | `/internal/commerce/exceptions/sweep` |
| 32 | `commerce-zatca-submit` | `every 5m` | commerce | `runZatcaSubmissions` | `/internal/commerce/zatca/submit` |
| 33 | `community-consent-reconcile` | `every 15m` | community | `reconcileConsentsAll` | `/internal/community/consents/reconcile` |
| 34 | `community-image-scan` | `every 2m` | community | `imageScanSweep` | `/internal/community/image-scan/sweep` |
| 35 | `community-purge` | `10 * * * *` | community | `purgeHourly` | `/internal/community/purge/hourly` |
| 36 | `config-betterstack-heartbeat` | `every 1h` | config | `schedulerHeartbeat` | `/internal/config/betterstack/ping` |
| 37 | `config-pubsub-canary` | `every 5m` | config | `publishCanary` | `/internal/config/pubsub-canary/publish` |
| 38 | `development-goals-daily` | `30 3 * * *` | development | `goalsDaily` | `/internal/development/goals/daily` |
| 39 | `development-outbox-relay` | `every 1m` | development | `relayOutbox` | `/internal/development/relay-outbox` |
| 40 | `documents-expiry-reminders` | `0 6 * * *` | documents | `expiryRemindersDaily` | `/internal/documents/reminders/daily` |
| 41 | `facilities-hire-contact-retention` | `20 3 * * *` | facilities | `purgeHirerContactsDaily` | `/internal/facilities/hire/contacts/purge-daily` |
| 42 | `facilities-recorder-retention` | `40 3 * * *` | facilities | `recorderRetentionDaily` | `/internal/facilities/recorder/retention` |
| 43 | `facilities-session-videos` | `*/5 * * * *` | facilities | `sessionVideosTick` | `/internal/facilities/session-videos` |
| 44 | `facilities-stream-gate` | `* * * * *` | facilities | `streamGateTick` | `/internal/facilities/stream-gate` |
| 45 | `facilities-stream-retention` | `50 3 * * *` | facilities | `streamRetentionDaily` | `/internal/facilities/stream-retention` |
| 46 | `files-export-purge` | `every 1h` | files | `exportPurge` | `/internal/files/export-purge` |
| 47 | `files-notice-hold-sweep` | `every 5m` | files | `noticeHoldSweep` | `/internal/files/notice-hold-sweep` |
| 48 | `files-object-cleanup` | `every 1h` | files | `objectCleanupSweep` | `/internal/files/object-cleanup-sweep` |
| 49 | `files-scan-sweep` | `every 1m` | files | `scanSweep` | `/internal/files/scan-sweep` |
| 50 | `files-staff-photo-hash-backfill` | `every 15m` | files | `staffPhotoHashBackfill` | `/internal/files/staff-photo-hash-backfill` |
| 51 | `finance-deliver` | `every 5m` | finance | `deliverPending` | `/internal/finance/deliver` |
| 52 | `finance-job-inputs-sweep` | `every 1h` | finance | `sweepFinanceJobInputs` | `/internal/finance/job-inputs/sweep` |
| 53 | `finance-retention-sweep` | `every 24h` | finance | `retentionSweep` | `/internal/finance/retention/sweep` |
| 54 | `frontdesk-visitor-retention` | `30 2 * * *` | frontdesk | `redactVisitorsDaily` | `/internal/front-desk/visitors/redact` |
| 55 | `iam-dsl-nomination-expiry-sweep` | `every 1h` | iam | `dslNominationSweep` | `/internal/iam/dsl-nominations/expiry-sweep` |
| 56 | `iam-grant-outbox-relay` | `every 1m` | iam | `relayGrantOutbox` | `/internal/iam/relay-grant-outbox` |
| 57 | `iam-invite-reminder-sweep` | `every 1h` | iam | `inviteReminderSweep` | `/internal/iam/invite-reminders/sweep` |
| 58 | `iam-job-inputs-sweep` | `every 1h` | iam | `sweepIamJobInputs` | `/internal/iam/job-inputs/sweep` |
| 59 | `identity-account-merge-sweep` | `every 15m` | identity | `sweepAccountMerges` | `/internal/identity/account-merges/sweep` |
| 60 | `identity-breach-recheck` | `17 * * * *` | identity | `breachRecheck` | `/internal/identity/breach-recheck` |
| 61 | `identity-erase-deleted-accounts` | `3 * * * *` | identity | `eraseDeletedAccountsCron` | `/internal/identity/erase-deleted-accounts/cron` |
| 62 | `identity-member-recovery` | `*/10 * * * *` | identity | `runMemberRecovery` | `/internal/identity/member-recovery/run` |
| 63 | `identity-oauth-purge` | `27 3 * * *` | identity | `purgeOAuth` | `/internal/identity/oauth/purge` |
| 64 | `identity-pending-reconcile` | `41 * * * *` | identity | `pendingReconcile` | `/internal/identity/pending-reconcile` |
| 65 | `identity-purge-data-exports` | `23 3 * * *` | identity | `purgeExpiredExportsNow` | `/internal/identity/data-exports/purge` |
| 66 | `identity-purge-sign-in-residue` | `37 3 * * *` | identity | `purgeSignInResidue` | `/internal/identity/purge-sign-in-residue` |
| 67 | `identity-security-events-purge` | `every 24h` | identity | `purgeSecurityEvents` | `/internal/identity/security-events/purge` |
| 68 | `identity-sso-domain-sweep` | `every 24h` | identity | `sweepSsoDomains` | `/internal/identity/sso-domains/sweep` |
| 69 | `identity-verify-code-length` | `11 * * * *` | identity | `checkVerifyCodeLength` | `/internal/identity/verify-code-length/check` |
| 70 | `marketing-boost-sync` | `every 1h` | marketing | `runBoostSync` | `/internal/marketing/boost-sync` |
| 71 | `marketing-crm-leads-sync` | `every 5m` | marketing | `syncCrmLeads` | `/internal/marketing/crm-leads/sync` |
| 72 | `marketing-dispatch` | `every 1m` | marketing | `runDispatch` | `/internal/marketing/dispatch/run` |
| 73 | `marketing-job-inputs-sweep` | `every 1h` | marketing | `sweepMarketingJobInputs` | `/internal/marketing/job-inputs/sweep` |
| 74 | `marketing-site-downloads-sweep` | `every 1h` | marketing | `runSiteDownloadSweep` | `/internal/marketing/site-downloads/sweep` |
| 75 | `marketing-site-forms-sweep` | `every 5m` | marketing | `sweepSiteForms` | `/internal/marketing/site-forms/sweep` |
| 76 | `marketing-site-images-sweep` | `every 1h` | marketing | `runSiteImageSweep` | `/internal/marketing/site-images/sweep` |
| 77 | `marketing-site-post-check` | `30 3 * * *` | marketing | `runSitePostCheck` | `/internal/marketing/site-posts/check` |
| 78 | `marketing-site-schedules` | `every 1m` | marketing | `runSiteSchedules` | `/internal/marketing/site-schedules/run` |
| 79 | `marketing-website-leads-retry` | `every 5m` | marketing | `retryWebsiteLeads` | `/internal/marketing/website-leads/retry` |
| 80 | `marketing-widget-connect-sweep` | `every 24h` | marketing | `runConnectRequestSweep` | `/internal/marketing/widget-connect/sweep` |
| 81 | `marketing-widget-keys-sweep` | `every 24h` | marketing | `runWidgetKeySweep` | `/internal/marketing/widget-keys/sweep` |
| 82 | `mediaday-meter-jobs` | `every 10m` | mediaday | `meterPortraitJobs` | `/internal/mediaday/meter-jobs` |
| 83 | `mediaday-run-jobs` | `every 1m` | mediaday | `runPortraitJob` | `/internal/mediaday/run-jobs` |
| 84 | `medical-alert-flag-republish` | `15 * * * *` | medical | `republishAlertFlagsCron` | `/internal/medical/alert-flags/republish/cron` |
| 85 | `medical-clearance-lifecycle` | `30 4 * * *` | medical | `clearanceLifecycleDaily` | `/internal/medical/clearance-lifecycle/daily` |
| 86 | `messaging-inbound-replay` | `every 5m` | messaging | `replayHeldReplies` | `/internal/messaging/inbound/replay` |
| 87 | `messaging-retention` | `30 3 * * *` | messaging | `purgeDaily` | `/internal/messaging/retention/daily` |
| 88 | `notifications-background-jobs` | `every 1m` | notifications | `sweepBackgroundJobs` | `/internal/notifications/jobs/sweep` |
| 89 | `notifications-betterstack-heartbeat` | `every 5m` | notifications | `notificationsHeartbeat` | `/internal/notifications/betterstack/ping` |
| 90 | `notifications-deliveries` | `every 1m` | notifications | `runDeliveries` | `/internal/notifications/deliveries/run` |
| 91 | `notifications-digests` | `every 15m` | notifications | `runDigests` | `/internal/notifications/digests/run` |
| 92 | `notifications-whatsapp-templates` | `every 1h` | notifications | `runWhatsAppTemplateSync` | `/internal/notifications/whatsapp-templates/sync` |
| 93 | `notifications-workflows` | `every 1m` | notifications | `runWorkflows` | `/internal/notifications/workflows/tick` |
| 94 | `ocr-sweep` | `45 3 * * *` | ocr | `ocrSweepDaily` | `/internal/ocr/sweep` |
| 95 | `ops-bootstrap` | `every 10m` | support | `opsBootstrap` | `/internal/support/ops-bootstrap` |
| 96 | `oversight-answer-media-purge` | `15 3 * * *` | oversight | `runAnswerMediaPurge` | `/internal/oversight/answer-media/purge` |
| 97 | `oversight-device-key-purge` | `45 3 * * *` | oversight | `runDeviceKeyPurge` | `/internal/oversight/device-keys/purge` |
| 98 | `oversight-figures` | `every 1h` | oversight | `runOversightFiguresJob` | `/internal/oversight/figures/run` |
| 99 | `payroll-deliver` | `every 5m` | payroll | `deliverPending` | `/internal/payroll/deliver` |
| 100 | `payroll-retention-sweep` | `every 24h` | payroll | `retentionSweep` | `/internal/payroll/retention/sweep` |
| 101 | `people-athlete-handover` | `every 1h` | people | `runAthleteHandover` | `/internal/people/athlete-handover` |
| 102 | `people-consent-legacy-export` | `every 5m` | people | `exportLegacyConsents` | `/internal/people/consent-legacy-export` |
| 103 | `people-enrollment-sweep` | `every 5m` | people | `sweep` | `/internal/people/sweep` |
| 104 | `people-facts-sweep` | `every 2m` | people | `sweepOwedFacts` | `/internal/people/facts-sweep` |
| 105 | `people-job-inputs-sweep` | `every 1h` | people | `sweepPeopleJobInputs` | `/internal/people/job-inputs/sweep` |
| 106 | `people-registration-kit-relay` | `every 1m` | people | `relayRegistrationKitReversals` | `/internal/people/registration-kit/relay` |
| 107 | `people-return-hold-address-key-purge` | `40 2 * * *` | people | `purgeExpiredAddressKeys` | `/internal/people/return-holds/address-keys/purge` |
| 108 | `people-website-leads-purge` | `30 2 * * *` | people | `purgeWebsiteLeads` | `/internal/people/website-leads/purge` |
| 109 | `person-registry-link-expiry` | `15 3 * * *` | person-registry | `runLinkExpiry` | `/internal/person-registry/expire-links` |
| 110 | `reports-digests` | `every 15m` | reports | `runDueDigests` | `/internal/reports/digests/cron` |
| 111 | `reports-job-inputs-sweep` | `every 1h` | reports | `sweepReportsJobInputs` | `/internal/reports/job-inputs/sweep` |
| 112 | `reports-weekly-digests` | `every 1h` | reports | `runWeeklyDigestsNow` | `/internal/reports/weekly-digests/cron` |
| 113 | `safety-credential-expiry` | `0 4 * * *` | safety | `credentialExpiryDaily` | `/internal/safety/credential-expiry/daily` |
| 114 | `safety-dsl-rota-check` | `every 15m` | safety | `dslRotaCheckCron` | `/internal/safety/dsl-rota/check/cron` |
| 115 | `safety-dsl-rota-delivery-check` | `every 1m` | safety | `checkDslRotaDelivery` | `/internal/safety/dsl-rota-delivery/check` |
| 116 | `safety-emergency-betterstack-heartbeat` | `every 5m` | safety | `emergencyHeartbeat` | `/internal/safety/emergency/betterstack/ping` |
| 117 | `safety-emergency-sweep` | `every 1m` | safety | `runEmergencySweep` | `/internal/safety/emergency-sweep/run` |
| 118 | `safety-late-pickups` | `every 5m` | safety | `latePickupsNow` | `/internal/safety/late-pickups/cron` |
| 119 | `safety-no-lead-reminder` | `0 7 * * *` | safety | `noLeadReminderCron` | `/internal/safety/no-lead/cron` |
| 120 | `safety-retention-sweep` | `every 24h` | safety | `retentionSweep` | `/internal/safety/retention/sweep` |
| 121 | `scheduling-coach-reminders` | `every 15m` | scheduling | `runCoachRemindersNow` | `/internal/scheduling/coach-reminders/cron` |
| 122 | `scheduling-smart-rsvp-reminders` | `every 15m` | scheduling | `runSmartRemindersNow` | `/internal/scheduling/rsvp-reminders/cron` |
| 123 | `scheduling-waitlist-offers` | `every 5m` | scheduling | `sweepSessionWaitlists` | `/internal/scheduling/waitlists/sweep` |
| 124 | `showcase-handoffs` | `every 15m` | showcase | `takedownHandoffs` | `/internal/showcase/handoffs` |
| 125 | `showcase-retention` | `40 3 * * *` | showcase | `retentionSweep` | `/internal/showcase/retention` |
| 126 | `showcase-run-jobs` | `every 1m` | showcase | `runRenderJobs` | `/internal/showcase/run-jobs` |
| 127 | `showcase-takedown` | `every 5m` | showcase | `takedownSweep` | `/internal/showcase/takedown` |
| 128 | `skills-clip-retention` | `25 3 * * *` | video-analysis | `skillsRetentionDaily` | `/internal/video/skills/retention/daily` |
| 129 | `studio-event-map-retention` | `20 3 * * *` | studio | `eventMapRetentionDaily` | `/internal/studio/event-map-retention` |
| 130 | `support-api-request-log-retention` | `35 3 * * *` | support | `apiKeyRequestRetention` | `/internal/support/api-key-requests/retention` |
| 131 | `support-app-request-mail` | `every 15m` | support | `appRequestMailRetry` | `/internal/support/app-requests/mail-retry` |
| 132 | `support-app-request-retention` | `40 3 * * *` | support | `appRequestRetention` | `/internal/support/app-requests/retention` |
| 133 | `support-grant-expiry` | `every 5m` | support | `expirySweep` | `/internal/support/expiry-sweep` |
| 134 | `support-health-sample` | `every 1h` | support | `sampleHealth` | `/internal/support/health-sample` |
| 135 | `tenancy-custom-domain-health` | `0 2 * * *` | tenancy | `domainHealthSweep` | `/internal/tenancy/custom-domains/health` |
| 136 | `tenancy-custom-domain-sweep` | `every 5m` | tenancy | `sweepCustomDomains` | `/internal/tenancy/custom-domains/sweep` |
| 137 | `tenancy-demo-seed-recover` | `every 5m` | tenancy | `recoverDemoSeed` | `/internal/tenancy/demo/recover` |
| 138 | `tenancy-dunning-sweep` | `every 1h` | tenancy | `dunningSweep` | `/internal/tenancy/dunning-sweep` |
| 139 | `tenancy-erasure-certificate-sweep` | `every 24h` | tenancy | `erasureCertificateSweep` | `/internal/tenancy/erasure/certificate-sweep` |
| 140 | `tenancy-erasure-sweep` | `every 1h` | tenancy | `erasureSweep` | `/internal/tenancy/erasure/sweep` |
| 141 | `tenancy-erasure-tombstone-sweep` | `every 24h` | tenancy | `erasureTombstoneSweep` | `/internal/tenancy/erasure/tombstone-sweep` |
| 142 | `tenancy-founding-notice-sweep` | `every 1h` | tenancy | `foundingNoticeSweep` | `/internal/tenancy/founding-notice-sweep` |
| 143 | `tenancy-job-inputs-sweep` | `every 1h` | tenancy | `sweepTenancyJobInputs` | `/internal/tenancy/job-inputs/sweep` |
| 144 | `tenancy-org-owner-backfill` | `every 6h` | tenancy | `backfillOrganizationOwners` | `/internal/tenancy/organizations/backfill-owners` |
| 145 | `tenancy-org-rollups` | `every 10m` | tenancy | `refreshStaleRollups` | `/internal/tenancy/rollups/refresh` |
| 146 | `tenancy-realm-host-sweep` | `every 24h` | tenancy | `sweepRealmHosts` | `/internal/tenancy/realm-hosts/sweep` |
| 147 | `tenancy-requirements-adopt` | `*/10 * * * *` | tenancy | `adoptRequirementItems` | `/internal/tenancy/requirements/adopt` |
| 148 | `tenancy-staff-photo-leaver-check` | `every 15m` | tenancy | `staffPhotoLeaverCheck` | `/internal/tenancy/staff-photos/leaver-check` |
| 149 | `tenancy-staff-photo-purge` | `every 6h` | tenancy | `staffPhotoPurgeSweep` | `/internal/tenancy/staff-photos/purge` |
| 150 | `tenancy-staff-transfer-sweep` | `every 1h` | tenancy | `staffTransferSweep` | `/internal/tenancy/staff-transfers/sweep` |
| 151 | `tenancy-trial-sweep` | `every 1h` | tenancy | `trialSweep` | `/internal/tenancy/trial-sweep` |
| 152 | `tenancy-type-modules-move` | `every 10m` | tenancy | `moveLegacyTypeOptIns` | `/internal/tenancy/type-modules/move-legacy` |
| 153 | `tenancy-workflows` | `every 1m` | tenancy | `runWorkflows` | `/internal/tenancy/workflows/tick` |
| 154 | `verification-evidence-retention` | `30 3 * * *` | verification | `evidenceRetentionDaily` | `/internal/verification/evidence-retention` |
| 155 | `video-allowance-reservation-expiry` | `every 1h` | video-allowance | `expireVideoUsageAll` | `/internal/video-allowance/usage/expire` |
| 156 | `video-allowance-usage-retention` | `10 4 * * *` | video-allowance | `purgeVideoUsageDaily` | `/internal/video-allowance/usage/retention` |
| 157 | `video-batch-poll` | `every 10m` | video-analysis | `batchPoll` | `/internal/video/batch/poll` |
| 158 | `video-highlights-retention` | `45 3 * * *` | video-analysis | `highlightRetentionDaily` | `/internal/video/highlights/retention/daily` |
| 159 | `video-raw-retention` | `15 3 * * *` | video-analysis | `retentionDaily` | `/internal/video/retention/daily` |
| 160 | `video-season-reel-retention` | `55 3 * * *` | video-analysis | `seasonReelRetentionDaily` | `/internal/video/season-reel/retention/daily` |
| 161 | `video-tracking-tick` | `every 10m` | video-analysis | `trackingTickEndpoint` | `/internal/video/tracking/tick` |
| 162 | `video-trial-retention` | `55 3 * * *` | video-analysis | `trialRetentionDaily` | `/internal/video/trials/retention/daily` |
| 163 | `wearables-webhook-reconcile` | `40 3 * * *` | wearables | `reconcileFootbarWebhooks` | `/internal/wearables/webhook/reconcile` |
| 164 | `webhooks-purge-deliveries` | `45 3 * * *` | webhooks | `purgeDeliveriesDaily` | `/internal/webhooks/purge-deliveries` |
| 165 | `website-content-counts-retention` | `20 3 * * *` | website | `purgeWebsiteContentCounts` | `/website.purgeWebsiteContentCounts` |
| 166 | `website-publish-due-pages` | `every 1m` | website | `publishDueWebsitePages` | `/website.publishDueWebsitePages` |
| 167 | `workforce-handover-retention` | `35 3 * * *` | workforce | `handoverRetentionDaily` | `/internal/workforce/handover-retention` |
| 168 | `workforce-status-sweep` | `every 10m` | workforce | `sweepStatuses` | `/internal/workforce/status-sweep` |
| 169 | `assistant-email-inbound` | `every 1m` | assistant | `pollAssistantEmail` | `/internal/assistant/channels/email/poll` |

Row 169 was added after the count above (ACA-3137 wave m1: the assistant reads its inbound mail from its bucket in the configured self-host region, RUNBOOK-PROD.md section 11); the scheduler table is generated and holds every cron.

## 4. The minimal change: one cron gateway (CTO yes 2 Dec; gateway: its own lane; scheduler: this folder)

### Shape

- **A new service, `platform/cron-gateway`**, with no database and no middlewares. It holds one
  endpoint:

  ```ts
  // the design as approved; the built endpoint is services/platform/cron-gateway (its README)
  export const runCron = api(
    { expose: true, auth: false, method: "POST", path: "/internal/cron/:name" },
    async (req: { name: string; key: Header<"X-Academorix-Cron-Key"> }): Promise<{ ok: true; ms: number }> => …,
  );
  ```

  A dedicated service keeps it away from `support`'s `principalGuard` and `humanOnly`
  middlewares, which are built for people. It also makes the change easy to delete when
  production goes back to Encore Cloud.

- **A dispatch table, `cron-dispatch.generated.ts`**, generated from `encore-resources.json`. It
  maps each cron name to the client call:
  `"ai-usage-retention": () => ai.foldOldUsageDaily()`, built through `~encore/clients`. It is never
  hand-written. A `--check`, like the existing `cron-catalogue.test.ts`, fails when a
  `new CronJob(` is added, renamed or removed.

- **Behaviour:**
  1. Without the self-host marker `ACADEMORIX_SELFHOST=1` (Encore Cloud), answer `not_found`
     before any key compare, whatever the key: the same answer as an unknown route.
  2. Compare `key` with the gateway key in constant time.
  3. A missing or unset key answers `permission_denied`. An unknown name answers `not_found`
     (allow-list = the table).
  4. Call the endpoint as an internal service call, the same path Encore Cloud's cron trigger
     takes.
  5. Log the cron name, the duration and the outcome. Never log a response body.

### The key

| Option                                                                                                                                     | Pros                                                                     | Cons                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **(a) Chosen (CTO 2 Dec).** An Encore secret `CronGatewayKey`, read only through `readAppSecret()` (AGENTS rule 8). On selfhost its value is the SecureString `/academorix/selfhost/production/secrets/CronGatewayKey`, passed in `SECRET_JSON`. | Follows the repo's secrets rule. It is the same mechanism as every other secret. | **A new secret NAME.** Under the NO NEW SECRETS rule it must exist in development, staging-aws and production-aws before it lands, or the next Encore Cloud roll blocks. It needs the owner to set a name. On Encore Cloud it can be any random value nobody uses. |
| (b) An environment variable `ACADEMORIX_CRON_GATEWAY_KEY`, read with `process.env` and set only by the selfhost host.                       | No Encore secret, no roll risk. Absent on Encore Cloud, so it fails closed there. | Breaks AGENTS rule 8 (secrets only through `secret()`). It needs a CTO exception.                                                                                                                                                                            |

### Never public: three layers

1. **The private Docker network.** The scheduler runs as a container on the same host and calls
   `http://academorix-app:8080/internal/cron/<name>`. The host publishes no port (see
   `src/app-stack.ts`).
2. **The tunnel refuses the path.** The Cloudflare Tunnel (token mode, remotely managed) gets as
   its FIRST ingress rule `path: (?i)^/+internal/+cron(/|$)` → `service: http_status:404`
   (`cloudflare/tunnel-ingress.production.json`). The path then never reaches the app from the
   internet. The CTO sets it through the Cloudflare API with the rest of the tunnel
   (RUNBOOK-PROD.md §3).
3. **The key header** (above).

On Encore Cloud the path exists on the public API, because `expose: true` is per endpoint and not
per environment. There the self-host marker closes it: Encore Cloud never sets
`ACADEMORIX_SELFHOST=1`, so every call answers `not_found` before the key is compared. The
production-selfhost app container sets the marker (`academorix-up`: `-e ACADEMORIX_SELFHOST=1`);
without it the scheduler's calls would answer `not_found` too.

### The scheduler container

Built on this branch: `scheduler/Dockerfile` (alpine 3.24.4 by digest, supercronic v0.2.51 checked
against its release SHA1SUM, curl, flock) runs `scheduler/crontab`, which
`node infra/selfhost/scripts/scheduler-crontab.mjs` generates from `encore-resources.json`
(`--check` fails when it is stale):

| Encore schedule | Crontab line            |
| --------------- | ----------------------- |
| `every Nm`      | `*/N * * * *`           |
| `every 1h`      | `0 * * * *`             |
| `every 6h`      | `0 */6 * * *`           |
| `every 24h`     | `0 0 * * *`             |
| cron expression | copied unchanged, UTC   |

Each Encore interval divides 24 h and starts at midnight UTC, which is the same series.

Each line runs `cron-call <name>` (`scheduler/cron-call`):

```
flock -n /tmp/cron-<name>.lock curl --config /run/cron/gateway.curlrc -fsS -o /dev/null -m 900 -X POST --data '' http://academorix-app:8080/internal/cron/<name>
```

- `flock -n` skips a run while the previous one is still going.
- A Better Stack heartbeat line (`cron-heartbeat`) every 5 minutes proves the scheduler is alive;
  it is a no-op while `/academorix/selfhost/production/betterstack-heartbeat-url` is unset.
- The key header (`X-Academorix-Cron-Key`) is in a curl config file, never on a command line or in
  the environment. `academorix-up` reads the SecureString
  `/academorix/selfhost/production/secrets/CronGatewayKey` by name into
  `/run/academorix/cron/gateway.curlrc` (tmpfs, mode 0400, owned by the container user 65532),
  mounted read-only at `/run/cron`. Without the key the scheduler does not start (fail closed);
  the app still starts.
- The response body is discarded; curl's one-line error goes to the container log.
- Image: `<repo>:scheduler-<sha>`, built and pushed with each release (RUNBOOK-PROD.md §4).

### Risks

1. **A new public path on Encore Cloud production.** Mitigated by the fail-closed key. Name it in
   the FIG-88 decision.
2. **Fan-out imports.** The gateway imports the clients of 40 services. Encore handles this, but
   it is the only service that depends on all the others. Keep it free of logic.
3. **Long jobs.** If a cron runs past `curl -m 900`, the scheduler logs a failure while the handler
   may still finish. Crons must stay idempotent; Encore already requires that.
4. **Drift.** A new cron that is missing from the table never runs on selfhost. The generated
   table plus `--check` in the box gate covers it. Lukas would add this line:
   `node infra/selfhost/scripts/encore-resources.mjs --check`.
5. **Double runs.** Two hosts with one scheduler each would run every cron twice. Production-selfhost
   has exactly one host. Any second host must run without the scheduler.
6. **Flags.** Many cron handlers check feature flags. The gateway changes nothing there: a cron
   whose flag is off still does nothing.

**Effort:** one new service (about 4 files), one generated table, one check. **0 of the 168 cron
endpoints are edited.**
