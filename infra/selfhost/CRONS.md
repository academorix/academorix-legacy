# Crons on self-hosted staging (ACA-3137)

Encore Cloud runs the app's cron jobs for us. A self-hosted image runs none: `encore build docker` prints
each job's endpoint and schedule, and something outside the app has to call them. Every job in this app is
a **private** endpoint (the gateway never serves it), so a scheduler reaches them through ONE
key-guarded cron gateway (CTO ruling, 2 Dec; "How the crons run" below). No job endpoint is made public.

The full list at the end of this file is generated from the Encore metadata by
`node infra/selfhost/gen-infra-config.mjs --write-docs`; `out/crons.json` has the same list for tools, and
`out/scheduler.crontab` is the scheduler's table for the minimum set.

## The minimum set for the D7 click-through

Without these, flows in the click-through stall: an academy stays half-made, an invite never sends, an
upload stays "scanning", `/health/pubsub` goes red. The CTO accepted this set; it is `STAGING_CRONS` in
`gen-infra-config.mjs`, which writes `out/scheduler.crontab` from it and refuses a name the app no longer has.

| Need | Job | Endpoint (service.endpoint, path) | Schedule | Why the click-through needs it |
| --- | --- | --- | --- | --- |
| Required | `tenancy-workflows` | `tenancy.runWorkflows` `/internal/tenancy/workflows/tick` | every 1 min | Scope-node provisioning: a new academy / branch finishes setting up |
| Required | `notifications-deliveries` | `notifications.runDeliveries` `/internal/notifications/deliveries/run` | every 1 min | Due and deferred notifications, retries (invites, notices) |
| Required | `notifications-workflows` | `notifications.runWorkflows` `/internal/notifications/workflows/tick` | every 1 min | Channel fallbacks and timeouts of a send |
| Required | `notifications-background-jobs` | `notifications.sweepBackgroundJobs` `/internal/notifications/jobs/sweep` | every 1 min | Imports / exports whose worker stopped |
| Required | `files-scan-sweep` | `files.scanSweep` `/internal/files/scan-sweep` | every 1 min | Uploads leave "scanning" |
| Required | `config-pubsub-canary` | `config.publishCanary` `/internal/config/pubsub-canary/publish` | every 5 min | Feeds `/health/pubsub` (smoke and monitors) |
| Recommended | `iam-grant-outbox-relay` | `iam.relayGrantOutbox` `/internal/iam/relay-grant-outbox` | every 1 min | Grant changes that missed their first publish |
| Recommended | `commerce-outbox-relay` | `commerce.relayOutbox` `/internal/commerce/relay-outbox` | every 1 min | Commerce events left in the outbox |
| Recommended | `attendance-outbox-relay` | `attendance.relayAttendanceOutbox` `/internal/attendance/relay-outbox` | every 1 min | Attendance outcomes left in the outbox |
| Recommended | `development-outbox-relay` | `development.relayOutbox` `/internal/development/relay-outbox` | every 1 min | Goal and audit events left in the outbox |
| Recommended | `people-facts-sweep` | `people.sweepOwedFacts` `/internal/people/facts-sweep` | every 2 min | Athlete snapshots committed but not published |
| Recommended | `tenancy-demo-seed-recover` | `tenancy.recoverDemoSeed` `/internal/tenancy/demo/recover` | every 5 min | A lost demo-world seed step |
| Recommended | `scheduling-waitlist-offers` | `scheduling.sweepSessionWaitlists` `/internal/scheduling/waitlists/sweep` | every 5 min | Waitlist offers lapse and move on |
| Recommended | `website-publish-due-pages` | `website.publishDueWebsitePages` `/website.publishDueWebsitePages` | every 1 min | Scheduled website pages go live |

Retention, purge, digest, reconciliation and heartbeat jobs are not needed on a stack of test data.

## How the crons run (approved design, CTO 2 Dec)

```
scheduler container (supercronic, UTC)                   app container (ACADEMORIX_SELFHOST=1)
  out/scheduler.crontab ── cron-call <name> ──POST /internal/cron/<name>──▶ cron gateway ──▶ the job's endpoint
                           X-Academorix-Cron-Key: <key>    (compose network)  (in-process client call)
```

- **The gateway** is one endpoint, `POST /internal/cron/:name`, in the service `platform/cron-gateway`
  (`services/platform/cron-gateway`, built in its own lane on `feat/aca-3137-cron-gateway-2026-12-02`; not in
  this folder). It compares the `X-Academorix-Cron-Key` header with the Encore secret `CronGatewayKey` in
  constant time and dispatches **only** when the key matches **and** the app runs with `ACADEMORIX_SELFHOST=1`:
  without the marker it answers `not_found` whatever the key (as on Encore Cloud), with a missing or wrong key
  `permission_denied` (CTO ruling 2 Dec, option 1; the gateway's README has the full table). An unknown name is refused (the allow-list is the generated dispatch table). It
  writes one audit line per call. None of the 168 job endpoints is edited.
- **The scheduler** is the compose service `scheduler` (`staging-scheduler/`): supercronic runs
  `out/scheduler.crontab`, one line per job of the minimum set above, each `cron-call <name>`. `flock -n`
  skips a run while the previous run of the same job is still going; curl has a 900 s limit and discards the
  response body, so the log holds the job name and curl's one-line error only.
- **The key** is a random value (`openssl rand -hex 32`) in the SSM SecureString
  `/academorix/selfhost/staging/secrets/CronGatewayKey` (in the region `SSM_REGION` in `.env` names: me-central-1 by
  default, or me-south-1; GCC only, with one staging exception: eu-north-1 together with `INTERIM_EU=1`, test data
  only, RUNBOOK.md Provision 4; `up.sh` refuses any other region). Production-selfhost's key sits in the stack's region,
  me-south-1 while me-central-1 is impaired (RUNBOOK-PROD.md §1), or the interim EU region for the interim
  production: eu-south-1, Milan (`--region eu-south-1 --interim-eu`), or the fallback eu-west-3, Paris
  (`--region eu-west-3 --interim-eu`), RUNBOOK-PROD.md §1a. `up.sh` reads it by name at every bring-up with every other Encore secret (the whole
  `/academorix/selfhost/staging/secrets/` path) into `SECRET_JSON`, the app's tmpfs env file (the infra config
  reads `{"$env": "SECRET_JSON"}`), and writes it as `CRON_GATEWAY_KEY` into the scheduler's own tmpfs env file
  (nobody hand-sets it). The scheduler's entrypoint moves
  it into a tmpfs curl config before any job runs. It is never in this repository, an image, a command line or a
  log. Production-selfhost reads `/academorix/selfhost/production/secrets/CronGatewayKey` the same way
  (Part B, `CRONS-PROD.md` §4).
- **Never public.** The host publishes no port but the app's `127.0.0.1` one; the Tunnel ingress answers
  404 for `/internal/cron/*` as its first rule (`cloudflare/tunnel-ingress.staging.json`, set by the CTO through the
  Cloudflare API); there is no Access application
  for it. On Encore Cloud the same path exists but always answers `not_found` (`ACADEMORIX_SELFHOST` is unset there).
- **Until the gateway lands** the app answers 404 for `/internal/cron/*`: the scheduler runs, and each job
  logs `curl: (22) … 404`, so the stalls the minimum set lists still happen.

| Hop | Auth |
| --- | --- |
| scheduler → app | compose network only; `X-Academorix-Cron-Key` = `CronGatewayKey`, constant-time compare; `ACADEMORIX_SELFHOST=1` |
| internet → `/internal/cron/*` | refused at the Tunnel (404); the gateway would refuse it anyway without the key |
| gateway → job | in-process call of the private endpoint through the generated service client (no network hop) |

To run more jobs than the minimum set, add their names to `STAGING_CRONS` and rebuild; every job must stay
idempotent (Encore requires it already). One scheduler per stack: a second host runs without it.

<!-- BEGIN GENERATED CRON LIST (gen-infra-config.mjs --write-docs) -->

168 cron jobs.

| Service | Job | Schedule | Endpoint path | Access | What it does |
| --- | --- | --- | --- | --- | --- |
| assistant | `assistant-draft-retention` | 45 3 * * * | `/internal/assistant/drafts/purge-daily` | private | Purge AI drafts older than 90 days |
| assistant | `assistant-prompt-retention` | 50 3 * * * | `/internal/assistant/prompts/purge-daily` | private | Purge saved AI chat prompts older than 90 days |
| assistant | `assistant-thread-retention` | 55 3 * * * | `/internal/assistant/threads/purge-daily` | private | Purge saved AI conversations idle for more than 90 days |
| assistant | `assistant-coach-brief` | 0 4 * * * | `/internal/assistant/workflows/coach-brief-daily` | private | Academorix AI: coach morning brief (opted-in coaches, flag off by default) |
| assistant | `assistant-family-weekly` | 0 15 * * 0 | `/internal/assistant/workflows/family-weekly` | private | Academorix AI: family weekly summary (opted-in guardians, flag off by default) |
| assistant | `assistant-morning-brief` | every 15 min | `/internal/assistant/brief/run-due` | private | Academorix AI: morning brief at each member's chosen time (opt-in, flag off by default) |
| assistant | `assistant-brief-run-retention` | 56 3 * * * | `/internal/assistant/brief/purge-daily` | private | Purge morning brief run records older than 90 days |
| assistant | `assistant-workflow-run-retention` | 58 3 * * * | `/internal/assistant/workflows/purge-daily` | private | Purge AI workflow run records older than 90 days |
| assistant | `assistant-connector-expiry` | 40 3 * * * | `/internal/assistant/connectors/purge-daily` | private | Purge outside assistant consents 30 days after they expired or were revoked |
| assistant | `assistant-approval-set-sweep` | every 60 min | `/internal/assistant/approvals/sweep-hourly` | private | Clear expired AI approval previews and purge approval sets 30 days after expiry |
| assistant | `assistant-channel-link-expiry` | 44 3 * * * | `/internal/assistant/channel-links/purge-daily` | private | Purge chat channel links 30 days after they expired or were revoked |
| assistant | `assistant-story-draft-retention` | 59 3 * * * | `/internal/assistant/stories/purge-daily` | private | Purge auto story drafts older than 90 days |
| assistant | `assistant-match-report-retention` | 57 3 * * * | `/internal/assistant/match-reports/purge-daily` | private | Purge match report drafts after 90 days and approved reports after 7 years (2 if no child) from approval |
| assistant | `assistant-outside-approval-sweep` | 17 * * * * | `/internal/assistant/approvals/requests/sweep` | private | Expire waiting outside assistant approvals and delete them 30 days later |
| attendance | `attendance-outbox-relay` | every 1 min | `/internal/attendance/relay-outbox` | private | Relay attendance outcomes (recorded / corrected) left in the outbox |
| calendar-sync | `calendar-sync-renew-channels` | every 60 min | `/internal/calendar-sync/renew-channels` | private | Renew calendar push channels / Graph subscriptions close to expiry |
| development | `development-goals-daily` | 30 3 * * * | `/internal/development/goals/daily` | private | Goals: auto-achieve, mark missed, due-soon notices |
| development | `development-outbox-relay` | every 1 min | `/internal/development/relay-outbox` | private | Relay development's goal and audit events left in the outbox |
| marketing | `marketing-dispatch` | every 1 min | `/internal/marketing/dispatch/run` | private | Send due marketing campaigns (quiet hours, caps, per-tenant batches) |
| marketing | `marketing-job-inputs-sweep` | every 60 min | `/internal/marketing/job-inputs/sweep` | private | Delete queued-job input (may hold personal data) a day after its last use |
| marketing | `marketing-site-downloads-sweep` | every 60 min | `/internal/marketing/site-downloads/sweep` | private | Website downloads: delete PDFs no website document has used for 30 days |
| marketing | `marketing-site-forms-sweep` | every 5 min | `/internal/marketing/site-forms/sweep` | private | Website forms: delete unconfirmed requests after 24 hours, batch the staff notice |
| marketing | `marketing-site-images-sweep` | every 60 min | `/internal/marketing/site-images/sweep` | private | Website pictures: re-read photo consent, delete withdrawn and long-unused pictures |
| marketing | `marketing-site-post-check` | 30 3 * * * | `/internal/marketing/site-posts/check` | private | Website: mark social post cards whose post is gone |
| marketing | `marketing-site-schedules` | every 1 min | `/internal/marketing/site-schedules/run` | private | Website: publish what was scheduled for now |
| marketing | `marketing-widget-connect-sweep` | every 1440 min | `/internal/marketing/widget-connect/sweep` | private | Website widget connect: delete requests that ended a day ago |
| marketing | `marketing-widget-keys-sweep` | every 1440 min | `/internal/marketing/widget-keys/sweep` | private | Website widget keys: delete keys stopped 90 days ago and old usage counts |
| marketing | `marketing-crm-leads-sync` | every 5 min | `/internal/marketing/crm-leads/sync` | private | Send website leads to the Twenty CRM (retry with backoff + 30-day purge) |
| marketing | `marketing-website-leads-retry` | every 5 min | `/internal/marketing/website-leads/retry` | private | Email website form submissions the landing could not deliver (retry + 30-day purge) |
| marketing | `marketing-boost-sync` | every 60 min | `/internal/marketing/boost-sync` | private | Boost: pause adverts whose switch or add-on ended, end finished boosts, refresh counts |
| messaging | `messaging-retention` | 30 3 * * * | `/internal/messaging/retention/daily` | private | Purge messages past retention (7 years with a minor, 2 years otherwise) |
| messaging | `messaging-inbound-replay` | every 5 min | `/internal/messaging/inbound/replay` | private | Replay inbound replies held while messaging was closed, once it is open again |
| people | `people-facts-sweep` | every 2 min | `/internal/people/facts-sweep` | private | Republish athlete snapshots (photo consent, name, status) that were committed but not published |
| people | `people-job-inputs-sweep` | every 60 min | `/internal/people/job-inputs/sweep` | private | Delete queued-job input (may hold personal data) a day after its last use |
| people | `people-enrollment-sweep` | every 5 min | `/internal/people/sweep` | private | Expire place offers, auto-offer freed places, complete due transfers |
| people | `people-website-leads-purge` | 30 2 * * * | `/internal/people/website-leads/purge` | private | Delete unconverted website leads after 12 months |
| people | `people-consent-legacy-export` | every 5 min | `/internal/people/consent-legacy-export` | private | Hand staff-recorded consents to the Consent Centre as legacy paper records (once each) |
| people | `people-athlete-handover` | every 60 min | `/internal/people/athlete-handover` | private | Tell athletes and guardians 30 days before 18, and hand the account over on the day |
| people | `people-registration-kit-relay` | every 1 min | `/internal/people/registration-kit/relay` | private | Put back kit of declined or withdrawn registrations; retry, then alert on a dead letter |
| people | `people-return-hold-address-key-purge` | 40 2 * * * | `/internal/people/return-holds/address-keys/purge` | private | Clear guardian return-hold address keys 12 months after the hold opened |
| reports | `reports-digests` | every 15 min | `/internal/reports/digests/cron` | private | Send scheduled report digests |
| reports | `reports-job-inputs-sweep` | every 60 min | `/internal/reports/job-inputs/sweep` | private | Delete queued-job input (may hold personal data) a day after its last use |
| reports | `reports-weekly-digests` | every 60 min | `/internal/reports/weekly-digests/cron` | private | Weekly digests (academy day + hour, default Sunday 18:00): staff and families |
| scheduling | `scheduling-coach-reminders` | every 15 min | `/internal/scheduling/coach-reminders/cron` | private | Coach session reminders and RSVP summaries, at each coach's own lead |
| scheduling | `scheduling-smart-rsvp-reminders` | every 15 min | `/internal/scheduling/rsvp-reminders/cron` | private | Smart RSVP reminder: regular attendees who haven't answered, once per session |
| scheduling | `scheduling-waitlist-offers` | every 5 min | `/internal/scheduling/waitlists/sweep` | private | Lapse expired waitlist offers and offer freed places |
| wearables | `wearables-webhook-reconcile` | 40 3 * * * | `/internal/wearables/webhook/reconcile` | private | Footbar: import sessions whose stale webhook deliveries were dropped |
| documents | `documents-expiry-reminders` | 0 6 * * * | `/internal/documents/reminders/daily` | private | Document expiry reminders to guardians (30 / 14 / 7 / 0 days, once each) |
| medical | `medical-clearance-lifecycle` | 30 4 * * * | `/internal/medical/clearance-lifecycle/daily` | private | Medical clearances: expiry reminders (30 / 14 / 7 / 0 days) and the lapse to ineligible |
| medical | `medical-alert-flag-republish` | 15 * * * * | `/internal/medical/alert-flags/republish/cron` | private | Medical alert flag: republish records still on an older rule (emergency information only) |
| safety | `safety-emergency-betterstack-heartbeat` | every 5 min | `/internal/safety/emergency/betterstack/ping` | private | Better Stack heartbeat: ping when emergency alerts can fan out (nothing stuck over 2 minutes) |
| safety | `safety-emergency-sweep` | every 1 min | `/internal/safety/emergency-sweep/run` | private | Emergency alerts: stage the hand-off again for sends that were interrupted, page on-call when one gives up |
| safety | `safety-credential-expiry` | 0 4 * * * | `/internal/safety/credential-expiry/daily` | private | Staff credentials: expiry reminders (30 / 14 / 7 / 0 days) and assignment blocking |
| safety | `safety-no-lead-reminder` | 0 * * * * | `/internal/safety/no-lead/cron` | private | Safeguarding: tell owners and admins a case has no safeguarding lead (no detail, daily at 07:00 UTC; hourly retry after a failed run) |
| safety | `safety-retention-sweep` | every 1440 min | `/internal/safety/retention/sweep` | private | Purge sealed safeguarding cases once the child is 25 and retention.safeguarding ends |
| safety | `safety-late-pickups` | every 5 min | `/internal/safety/late-pickups/cron` | private | Late pickup: children still waiting after their session ended (count only) |
| safety | `safety-dsl-rota-check` | every 15 min | `/internal/safety/dsl-rota/check/cron` | private | Safeguarding lead rota: repair it from iam's dsl grants and alert Ops on any drift (counts only) |
| safety | `safety-dsl-rota-delivery-check` | every 1 min | `/internal/safety/dsl-rota-delivery/check` | private | DSL rota delivery: log when grant changes wait over 10 min or dead-letter (counts only) |
| showcase | `showcase-run-jobs` | every 1 min | `/internal/showcase/run-jobs` | private | Showcase: render queued jobs |
| showcase | `showcase-takedown` | every 5 min | `/internal/showcase/takedown` | private | Showcase: take-down sweep |
| showcase | `showcase-handoffs` | every 15 min | `/internal/showcase/handoffs` | private | Showcase: take-down hand-offs |
| showcase | `showcase-retention` | 40 3 * * * | `/internal/showcase/retention` | private | Showcase: retention |
| community | `community-consent-reconcile` | every 15 min | `/internal/community/consents/reconcile` | private | Community: re-read people's photo consent and the Consent Centre's answers (a lost event) |
| community | `community-purge` | 10 * * * * | `/internal/community/purge/hourly` | private | Community: expire stories, drop removed media, purge past retention, delete old replays |
| community | `community-image-scan` | every 2 min | `/internal/community/image-scan/sweep` | private | Community: check new photos with the image moderation provider (holds only, never removes) |
| frontdesk | `frontdesk-visitor-retention` | 30 2 * * * | `/internal/front-desk/visitors/redact` | private | Redact visitor names 30 days after sign-out |
| identity | `identity-breach-recheck` | 17 * * * * | `/internal/identity/breach-recheck` | private | Re-check passwords accepted while the breach lookup was unavailable |
| identity | `identity-erase-deleted-accounts` | 3 * * * * | `/internal/identity/erase-deleted-accounts/cron` | private | Erase deleted accounts within 30 days of the deletion request |
| identity | `identity-pending-reconcile` | 41 * * * * | `/internal/identity/pending-reconcile` | private | Re-publish email-verified for pending memberships of verified users |
| identity | `identity-purge-sign-in-residue` | 37 3 * * * | `/internal/identity/purge-sign-in-residue` | private | Delete expired sign-in links, codes and Ops sign-in requests |
| identity | `identity-purge-data-exports` | 23 3 * * * | `/internal/identity/data-exports/purge` | private | Delete account data export files whose download link has expired |
| identity | `identity-verify-code-length` | 11 * * * * | `/internal/identity/verify-code-length/check` | private | Check the SMS Verify code length is six |
| identity | `identity-member-recovery` | */10 * * * * | `/internal/identity/member-recovery/run` | private | Complete member recovery requests whose wait is over |
| identity | `identity-account-merge-sweep` | every 15 min | `/internal/identity/account-merges/sweep` | private | Run approved account merges after their 72 hours, lapse old requests, drop old aliases |
| identity | `identity-security-events-purge` | every 1440 min | `/internal/identity/security-events/purge` | private | Purge security events older than two years |
| identity | `identity-sso-domain-sweep` | every 1440 min | `/internal/identity/sso-domains/sweep` | private | Re-check single-sign-on email domains |
| identity | `identity-oauth-purge` | 27 3 * * * | `/internal/identity/oauth/purge` | private | Delete ended OAuth codes, tokens and grants, and unused registered clients |
| person-registry | `person-registry-link-expiry` | 15 3 * * * | `/internal/person-registry/expire-links` | private | Expire Academorix ID link requests unanswered for 14 days |
| oversight | `oversight-answer-media-purge` | 15 3 * * * | `/internal/oversight/answer-media/purge` | private | Oversight: delete video and voice answers past their retention |
| oversight | `oversight-device-key-purge` | 45 3 * * * | `/internal/oversight/device-keys/purge` | private | Oversight: delete inspectors' device keys past their last usable day |
| oversight | `oversight-figures` | every 60 min | `/internal/oversight/figures/run` | private | Oversight: work out every authority's figures from its register |
| commerce | `commerce-guest-contacts-purge` | 40 1 * * * | `/internal/commerce/guest-contacts/purge` | private | Delete guest invoice contact addresses past their retention |
| commerce | `commerce-dunning` | 0 5 * * * | `/internal/commerce/dunning/daily` | private | Membership billing + dunning (reminders, autopay retries, final notice, suspension) |
| commerce | `commerce-credit-expiry` | 15 0 * * * | `/internal/commerce/credit-expiry/daily` | private | Expire wallet credit past its last day (breakage posting) |
| commerce | `commerce-unit-expiry` | 20 0 * * * | `/internal/commerce/unit-expiry/daily` | private | Expire session units past their last day; 7- and 1-day expiry notices |
| commerce | `commerce-zatca-submit` | every 5 min | `/internal/commerce/zatca/submit` | private | ZATCA Phase 2: clear (B2B) / report (B2C) signed invoices, with retries |
| commerce | `commerce-reconcile` | 30 4 * * * | `/internal/commerce/reconcile/daily` | private | Stripe ↔ ledger reconciliation of each academy's connected account |
| commerce | `commerce-fx-backfill` | 40 4 * * * | `/internal/commerce/fx-backfill/daily` | private | Convert invoices, payments and refunds that have no frozen reporting-currency rate |
| commerce | `commerce-settings-move` | 17 * * * * | `/internal/commerce/settings/move-all` | private | Copy any not-yet-moved commerce settings row into the Settings Service |
| commerce | `commerce-job-inputs-sweep` | every 60 min | `/internal/commerce/job-inputs/sweep` | private | Delete queued-job input (may hold personal data) a day after its last use |
| commerce | `commerce-outbox-relay` | every 1 min | `/internal/commerce/relay-outbox` | private | Relay commerce's audit + domain events left in the outbox |
| commerce | `commerce-retention-sweep` | every 1440 min | `/internal/commerce/retention/sweep` | private | Purge an erased academy's ledger and financial records once retention.financial.years have passed since the end of each record's VAT period |
| commerce | `commerce-unresolved-reservations` | every 60 min | `/internal/commerce/exceptions/sweep` | private | Queue reservations still waiting 24 h after their session ended |
| commerce | `commerce-funding-holds` | every 1 min | `/internal/commerce/funding/sweep-holds` | private | Release booking funding holds nobody confirmed |
| finance | `finance-deliver` | every 5 min | `/internal/finance/deliver` | private | Deliver finance's pending audit events and ledger postings |
| finance | `finance-retention-sweep` | every 1440 min | `/internal/finance/retention/sweep` | private | Purge an erased academy's payroll and expense records once retention.financial.years have passed since the end of each record's VAT period |
| finance | `finance-job-inputs-sweep` | every 60 min | `/internal/finance/job-inputs/sweep` | private | Delete queued-job input (may hold personal data) a day after its last use |
| ai | `ai-usage-retention` | 55 3 * * * | `/internal/ai/usage/fold-daily` | private | Fold AI usage detail past the retention period into monthly totals |
| ai | `ai-video-reservation-expiry` | every 60 min | `/internal/ai/video/expire-reservations` | private | Give back Video Analytics reservations a lost job never settled or released |
| audit | `audit-retention-sweep` | every 1440 min | `/internal/audit/retention/sweep` | private | Purge an erased academy's audit log once retention.audit.years ends |
| config | `config-betterstack-heartbeat` | every 60 min | `/internal/config/betterstack/ping` | private | Better Stack heartbeat: the cron scheduler is running |
| config | `config-pubsub-canary` | every 5 min | `/internal/config/pubsub-canary/publish` | private | Pub/Sub canary: publish one test event (a time only) for the delivery health check |
| files | `files-export-purge` | every 60 min | `/internal/files/export-purge` | private | Remove export files a day after they were made |
| files | `files-object-cleanup` | every 60 min | `/internal/files/object-cleanup-sweep` | private | Retry object removals that failed, and flag the stuck ones |
| files | `files-scan-sweep` | every 1 min | `/internal/files/scan-sweep` | private | Read virus-scan verdicts for queued uploads; alert when one is overdue |
| files | `files-notice-hold-sweep` | every 5 min | `/internal/files/notice-hold-sweep` | private | Hold family-visible copies of staff photos not cleared for families (notice, replaced, left, withdrawn); restore them when cleared |
| files | `files-staff-photo-hash-backfill` | every 15 min | `/internal/files/staff-photo-hash-backfill` | private | Hash staff official photos that have no content hash yet; delete hashes of uploads never attached |
| iam | `iam-invite-reminder-sweep` | every 60 min | `/internal/iam/invite-reminders/sweep` | private | Remind inviters and invitees once before a staff invite expires |
| iam | `iam-job-inputs-sweep` | every 60 min | `/internal/iam/job-inputs/sweep` | private | Delete queued-job input (may hold personal data) a day after its last use |
| iam | `iam-dsl-nomination-expiry-sweep` | every 60 min | `/internal/iam/dsl-nominations/expiry-sweep` | private | Close safeguarding lead requests that ran out after 7 days and tell the person who asked |
| iam | `iam-grant-outbox-relay` | every 1 min | `/internal/iam/relay-grant-outbox` | private | Relay iam's grant-changed events left in the outbox |
| notifications | `notifications-deliveries` | every 1 min | `/internal/notifications/deliveries/run` | private | Send due / deferred notifications, retry failed deliveries, release scheduled announcements |
| notifications | `notifications-digests` | every 15 min | `/internal/notifications/digests/run` | private | Send daily digests at each recipient's digest time |
| notifications | `notifications-betterstack-heartbeat` | every 5 min | `/internal/notifications/betterstack/ping` | private | Better Stack heartbeat: ping when deliveries are flowing (nothing stuck over 10 minutes) |
| notifications | `notifications-background-jobs` | every 1 min | `/internal/notifications/jobs/sweep` | private | Background jobs: resume a queued import / export whose worker stopped, or fail it |
| notifications | `notifications-workflows` | every 1 min | `/internal/notifications/workflows/tick` | private | Run due workflow steps: WhatsApp receipt timeouts, SMS / email fallback, retries |
| notifications | `notifications-whatsapp-templates` | every 60 min | `/internal/notifications/whatsapp-templates/sync` | private | Sync WhatsApp template approval status from Meta |
| ocr | `ocr-sweep` | 45 3 * * * | `/internal/ocr/sweep` | private | Document scans: expire stale reviews and purge extracted values past retention |
| support | `support-health-sample` | every 60 min | `/internal/support/health-sample` | private | Keep an hourly sample of the platform health counts for the ops dashboard |
| support | `support-grant-expiry` | every 5 min | `/internal/support/expiry-sweep` | private | Expire support access grants, end their sessions and notify the grantor |
| support | `ops-bootstrap` | every 10 min | `/internal/support/ops-bootstrap` | private | Add the first Ops operators from the OpsBootstrapOperators secret (once, on an empty roster) |
| support | `support-api-request-log-retention` | 35 3 * * * | `/internal/support/api-key-requests/retention` | private | Drop API key request log rows older than 90 days |
| support | `support-app-request-mail` | every 15 min | `/internal/support/app-requests/mail-retry` | private | Mail app requests from the Apps store that the support mailbox does not have yet |
| support | `support-app-request-retention` | 40 3 * * * | `/internal/support/app-requests/retention` | private | Delete app requests older than 90 days |
| tenancy | `tenancy-org-owner-backfill` | every 360 min | `/internal/tenancy/organizations/backfill-owners` | private | Organisations with no member: the user owning every academy becomes owner |
| tenancy | `tenancy-org-rollups` | every 10 min | `/internal/tenancy/rollups/refresh` | private | Organisation home: refresh dirty and hour-old academy roll-ups |
| tenancy | `tenancy-job-inputs-sweep` | every 60 min | `/internal/tenancy/job-inputs/sweep` | private | Delete queued-job input (may hold personal data) a day after its last use |
| tenancy | `tenancy-trial-sweep` | every 60 min | `/internal/tenancy/trial-sweep` | private | Trial reminders on day 10 and 14; read-only after day 15 |
| tenancy | `tenancy-founding-notice-sweep` | every 60 min | `/internal/tenancy/founding-notice-sweep` | private | Founding academies: notice of the first charge before the free months end |
| tenancy | `tenancy-demo-seed-recover` | every 5 min | `/internal/tenancy/demo/recover` | private | Republish a lost demo-world seed step (up to 4 times) before the run reads interrupted |
| tenancy | `tenancy-dunning-sweep` | every 60 min | `/internal/tenancy/dunning-sweep` | private | Apply automatic read-only / suspended stages to unpaid academies |
| tenancy | `tenancy-erasure-sweep` | every 60 min | `/internal/tenancy/erasure/sweep` | private | Publish erasure `due` once a closing academy's grace period ends |
| tenancy | `tenancy-erasure-tombstone-sweep` | every 1440 min | `/internal/tenancy/erasure/tombstone-sweep` | private | Replay erasure for academies a restored backup brought back; drop expired tombstones |
| tenancy | `tenancy-erasure-certificate-sweep` | every 1440 min | `/internal/tenancy/erasure/certificate-sweep` | private | Issue missed certificates of erasure and delete those past their audit retention |
| tenancy | `tenancy-custom-domain-sweep` | every 5 min | `/internal/tenancy/custom-domains/sweep` | private | Re-check custom domains that aren't live yet |
| tenancy | `tenancy-custom-domain-health` | 0 2 * * * | `/internal/tenancy/custom-domains/health` | private | Check that live custom domains still have their records and certificate |
| tenancy | `tenancy-staff-transfer-sweep` | every 60 min | `/internal/tenancy/staff-transfers/sweep` | private | Complete approved staff transfers on their effective date |
| tenancy | `tenancy-staff-photo-purge` | every 360 min | `/internal/tenancy/staff-photos/purge` | private | Delete official photos of people who left 30 days ago |
| tenancy | `tenancy-workflows` | every 1 min | `/internal/tenancy/workflows/tick` | private | Run due workflow steps: scope-node provisioning, retries, crashed-worker leases |
| tenancy | `tenancy-realm-host-sweep` | every 1440 min | `/internal/tenancy/realm-hosts/sweep` | private | Re-check organization and authority sign-in hosts |
| tenancy | `tenancy-type-modules-move` | every 10 min | `/internal/tenancy/type-modules/move-legacy` | private | Business type: move config's overrides of true into each academy's added modules, once |
| tenancy | `tenancy-staff-photo-leaver-check` | every 15 min | `/internal/tenancy/staff-photos/leaver-check` | private | Take down leavers' staff photos a lost event missed; alert Ops (counts only) |
| tenancy | `tenancy-requirements-adopt` | */10 * * * * | `/internal/tenancy/requirements/adopt` | private | Requirements: hand the old review items to the one register |
| verification | `verification-evidence-retention` | 30 3 * * * | `/internal/verification/evidence-retention` | private | Identity checks: delete provider-held evidence past its retention deadline |
| webhooks | `webhooks-purge-deliveries` | 45 3 * * * | `/internal/webhooks/purge-deliveries` | private | Webhooks: delete delivery-log rows older than 30 days |
| mediaday | `mediaday-run-jobs` | every 1 min | `/internal/mediaday/run-jobs` | private | Media day: run queued portrait jobs |
| mediaday | `mediaday-meter-jobs` | every 10 min | `/internal/mediaday/meter-jobs` | private | Media day: charge unmetered portraits |
| website | `website-publish-due-pages` | every 1 min | `/website.publishDueWebsitePages` | private | Publish the website pages that were scheduled |
| website | `website-content-counts-retention` | 20 3 * * * | `/website.purgeWebsiteContentCounts` | private | Purge website redirect and fallback counters older than 90 days |
| studio | `studio-event-map-retention` | 20 3 * * * | `/internal/studio/event-map-retention` | private | Shot & event maps: delete events past each academy's retention window |
| facilities | `facilities-hire-contact-retention` | 20 3 * * * | `/internal/facilities/hire/contacts/purge-daily` | private | Clear an outside hirer's name, email and phone 24 months after the hire (first run: dry run) |
| facilities | `facilities-recorder-retention` | 40 3 * * * | `/internal/facilities/recorder/retention` | private | Purge venue recordings 30 days after they were made |
| facilities | `facilities-stream-gate` | * * * * * | `/internal/facilities/stream-gate` | private | Run the consent gate for cameras that stream themselves |
| facilities | `facilities-stream-retention` | 50 3 * * * | `/internal/facilities/stream-retention` | private | Tidy camera drafts and purge camera stream recordings after 30 days |
| facilities | `facilities-session-videos` | */5 * * * * | `/internal/facilities/session-videos` | private | File recorded sessions as their match videos |
| video-allowance | `video-allowance-reservation-expiry` | every 60 min | `/internal/video-allowance/usage/expire` | private | Give back Video Analytics reservations a lost job never settled or released |
| video-allowance | `video-allowance-usage-retention` | 10 4 * * * | `/internal/video-allowance/usage/retention` | private | Delete Video Analytics job rows past the academy's AI usage retention period |
| video-analysis | `video-highlights-retention` | 45 3 * * * | `/internal/video/highlights/retention/daily` | private | Video highlights: delete reels after the season ends |
| video-analysis | `video-raw-retention` | 15 3 * * * | `/internal/video/retention/daily` | private | Video analysis: purge raw match video 30 days after upload |
| video-analysis | `video-batch-poll` | every 10 min | `/internal/video/batch/poll` | private | Video analysis: reconcile remote jobs (timeouts, lost callbacks, leftover outputs) |
| video-analysis | `skills-clip-retention` | 25 3 * * * | `/internal/video/skills/retention/daily` | private | Skills challenges: purge raw clips after the academy's retention (30 days at most) |
| video-analysis | `video-trial-retention` | 55 3 * * * | `/internal/video/trials/retention/daily` | private | Trial-day video: delete trialists' clips and stats after the trial closes |
| video-analysis | `video-tracking-tick` | every 10 min | `/internal/video/tracking/tick` | private | Video analysis: move tracking files on (rewrites owed, recomputes, retention) |
| video-analysis | `video-season-reel-retention` | 55 3 * * * | `/internal/video/season-reel/retention/daily` | private | Season reels: delete 60 days after the season ends |
| payroll | `payroll-deliver` | every 5 min | `/internal/payroll/deliver` | private | Deliver payroll's pending audit events and ledger postings |
| payroll | `payroll-retention-sweep` | every 1440 min | `/internal/payroll/retention/sweep` | private | Purge an erased academy's pay runs and pay profiles once retention.financial.years have passed since the end of each record's VAT period |
| workforce | `workforce-handover-retention` | 35 3 * * * | `/internal/workforce/handover-retention` | private | Shift handovers: delete 90 days after they were written |
| workforce | `workforce-status-sweep` | every 10 min | `/internal/workforce/status-sweep` | private | Workforce: clear staff status words past their end |

<!-- END GENERATED CRON LIST -->
