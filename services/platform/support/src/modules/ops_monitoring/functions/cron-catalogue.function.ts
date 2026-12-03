// Academorix file contract:
// Purpose: Static catalogue of every Encore cron job in the backend (name, purpose, schedule, service) for the ops console.
// Boundary: what cron-catalogue.function declares and nothing the rest of the ops_monitoring module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
/**
 * The ops console's list of every Encore cron in services/ (ACA-505), kept in step with the source
 * by `ops-jobs.test.ts`; people's registration kit put-back relay (ACA-1912) is one of them.
 */
import type { OperatorCronWire } from "../../support/functions/wire.function";

/*
 * Every Encore CronJob in services/ (ACA-505, the ops console’s Technical ops): name, what it
 * does, its schedule (`every 5m` or a UTC cron expression) and the service folder. Encore has no
 * runtime listing, so this is kept in step with the source by cron-catalogue.test.ts, which scans
 * every `new CronJob(` and prints the exact rows to paste when one is added, renamed or removed.
 * Run history and next run live in the Encore Cloud dashboard (Crons).
 */
export const CRON_CATALOGUE: readonly OperatorCronWire[] = [
  {
    name: "ai-usage-retention",
    title: "Fold AI usage detail past the retention period into monthly totals",
    schedule: "55 3 * * *",
    service: "platform/ai",
  },
  {
    name: "ai-video-reservation-expiry",
    title: "Give back Video Analytics reservations a lost job never settled or released",
    schedule: "every 1h",
    service: "platform/ai",
  },
  {
    name: "assistant-approval-set-sweep",
    title: "Clear expired AI approval previews and purge approval sets 30 days after expiry",
    schedule: "every 1h",
    service: "academorix/assistant",
  },
  {
    name: "assistant-brief-run-retention",
    title: "Purge morning brief run records older than 90 days",
    schedule: "56 3 * * *",
    service: "academorix/assistant",
  },
  {
    name: "assistant-channel-link-expiry",
    title: "Purge chat channel links 30 days after they expired or were revoked",
    schedule: "44 3 * * *",
    service: "academorix/assistant",
  },
  {
    name: "assistant-coach-brief",
    title: "Academorix AI: coach morning brief (opted-in coaches, flag off by default)",
    schedule: "0 4 * * *",
    service: "academorix/assistant",
  },
  {
    name: "assistant-connector-expiry",
    title: "Purge outside assistant consents 30 days after they expired or were revoked",
    schedule: "40 3 * * *",
    service: "academorix/assistant",
  },
  {
    name: "assistant-draft-retention",
    title: "Purge AI drafts older than 90 days",
    schedule: "45 3 * * *",
    service: "academorix/assistant",
  },
  {
    name: "assistant-email-inbound",
    title:
      "Academorix AI: read the assistant's inbound email from its bucket (off until configured)",
    schedule: "every 1m",
    service: "academorix/assistant",
  },
  {
    name: "assistant-family-weekly",
    title: "Academorix AI: family weekly summary (opted-in guardians, flag off by default)",
    schedule: "0 15 * * 0",
    service: "academorix/assistant",
  },
  {
    name: "assistant-match-report-retention",
    title:
      "Purge match report drafts after 90 days and approved reports after 7 years (2 if no child) from approval",
    schedule: "57 3 * * *",
    service: "academorix/assistant",
  },
  {
    name: "assistant-morning-brief",
    title:
      "Academorix AI: morning brief at each member's chosen time (opt-in, flag off by default)",
    schedule: "every 15m",
    service: "academorix/assistant",
  },
  {
    name: "assistant-outside-approval-sweep",
    title: "Expire waiting outside assistant approvals and delete them 30 days later",
    schedule: "17 * * * *",
    service: "academorix/assistant",
  },
  {
    name: "assistant-prompt-retention",
    title: "Purge saved AI chat prompts older than 90 days",
    schedule: "50 3 * * *",
    service: "academorix/assistant",
  },
  {
    name: "assistant-story-draft-retention",
    title: "Purge auto story drafts older than 90 days",
    schedule: "59 3 * * *",
    service: "academorix/assistant",
  },
  {
    name: "assistant-thread-retention",
    title: "Purge saved AI conversations idle for more than 90 days",
    schedule: "55 3 * * *",
    service: "academorix/assistant",
  },
  {
    name: "assistant-workflow-run-retention",
    title: "Purge AI workflow run records older than 90 days",
    schedule: "58 3 * * *",
    service: "academorix/assistant",
  },
  {
    name: "attendance-outbox-relay",
    title: "Relay attendance outcomes (recorded / corrected) left in the outbox",
    schedule: "every 1m",
    service: "academorix/attendance",
  },
  {
    name: "audit-retention-sweep",
    title: "Purge an erased academy's audit log once retention.audit.years ends",
    schedule: "every 24h",
    service: "platform/audit",
  },
  {
    name: "calendar-sync-renew-channels",
    title: "Renew calendar push channels / Graph subscriptions close to expiry",
    schedule: "every 1h",
    service: "academorix/calendar-sync",
  },
  {
    name: "commerce-credit-expiry",
    title: "Expire wallet credit past its last day (breakage posting)",
    schedule: "15 0 * * *",
    service: "pay/commerce",
  },
  {
    name: "commerce-dunning",
    title: "Membership billing + dunning (reminders, autopay retries, final notice, suspension)",
    schedule: "0 5 * * *",
    service: "pay/commerce",
  },
  {
    name: "commerce-funding-holds",
    title: "Release booking funding holds nobody confirmed",
    schedule: "every 1m",
    service: "pay/commerce",
  },
  {
    name: "commerce-fx-backfill",
    title: "Convert invoices, payments and refunds that have no frozen reporting-currency rate",
    schedule: "40 4 * * *",
    service: "pay/commerce",
  },
  {
    name: "commerce-guest-contacts-purge",
    title: "Delete guest invoice contact addresses past their retention",
    schedule: "40 1 * * *",
    service: "pay/commerce",
  },
  {
    name: "commerce-job-inputs-sweep",
    title: "Delete queued-job input (may hold personal data) a day after its last use",
    schedule: "every 1h",
    service: "pay/commerce",
  },
  {
    name: "commerce-outbox-relay",
    title: "Relay commerce's audit + domain events left in the outbox",
    schedule: "every 1m",
    service: "pay/commerce",
  },
  {
    name: "commerce-reconcile",
    title: "Stripe ↔ ledger reconciliation of each academy's connected account",
    schedule: "30 4 * * *",
    service: "pay/commerce",
  },
  {
    name: "commerce-retention-sweep",
    title:
      "Purge an erased academy's ledger and financial records once retention.financial.years have passed since the end of each record's VAT period",
    schedule: "every 24h",
    service: "pay/commerce",
  },
  {
    name: "commerce-settings-move",
    title: "Copy any not-yet-moved commerce settings row into the Settings Service",
    schedule: "17 * * * *",
    service: "pay/commerce",
  },
  {
    name: "commerce-unit-expiry",
    title: "Expire session units past their last day; 7- and 1-day expiry notices",
    schedule: "20 0 * * *",
    service: "pay/commerce",
  },
  {
    name: "commerce-unresolved-reservations",
    title: "Queue reservations still waiting 24 h after their session ended",
    schedule: "every 1h",
    service: "pay/commerce",
  },
  {
    name: "commerce-zatca-submit",
    title: "ZATCA Phase 2: clear (B2B) / report (B2C) signed invoices, with retries",
    schedule: "every 5m",
    service: "pay/commerce",
  },
  {
    name: "community-consent-reconcile",
    title:
      "Community: re-read people's photo consent and the Consent Centre's answers (a lost event)",
    schedule: "every 15m",
    service: "community/community",
  },
  {
    name: "community-image-scan",
    title:
      "Community: check new photos with the image moderation provider (holds only, never removes)",
    schedule: "every 2m",
    service: "community/community",
  },
  {
    name: "community-purge",
    title:
      "Community: expire stories, drop removed media, purge past retention, delete old replays",
    schedule: "10 * * * *",
    service: "community/community",
  },
  {
    name: "config-betterstack-heartbeat",
    title: "Better Stack heartbeat: the cron scheduler is running",
    schedule: "every 1h",
    service: "platform/config",
  },
  {
    name: "config-pubsub-canary",
    title: "Pub/Sub canary: publish one test event (a time only) for the delivery health check",
    schedule: "every 5m",
    service: "platform/config",
  },
  {
    name: "development-goals-daily",
    title: "Goals: auto-achieve, mark missed, due-soon notices",
    schedule: "30 3 * * *",
    service: "academorix/development",
  },
  {
    name: "development-outbox-relay",
    title: "Relay development's goal and audit events left in the outbox",
    schedule: "every 1m",
    service: "academorix/development",
  },
  {
    name: "documents-expiry-reminders",
    title: "Document expiry reminders to guardians (30 / 14 / 7 / 0 days, once each)",
    schedule: "0 6 * * *",
    service: "care/documents",
  },
  {
    name: "facilities-hire-contact-retention",
    title:
      "Clear an outside hirer's name, email and phone 24 months after the hire (first run: dry run)",
    schedule: "20 3 * * *",
    service: "venue/facilities",
  },
  {
    name: "facilities-recorder-retention",
    title: "Purge venue recordings 30 days after they were made",
    schedule: "40 3 * * *",
    service: "venue/facilities",
  },
  {
    name: "facilities-session-videos",
    title: "File recorded sessions as their match videos",
    schedule: "*/5 * * * *",
    service: "venue/facilities",
  },
  {
    name: "facilities-stream-gate",
    title: "Run the consent gate for cameras that stream themselves",
    schedule: "* * * * *",
    service: "venue/facilities",
  },
  {
    name: "facilities-stream-retention",
    title: "Tidy camera drafts and purge camera stream recordings after 30 days",
    schedule: "50 3 * * *",
    service: "venue/facilities",
  },
  {
    name: "files-export-purge",
    title: "Remove export files a day after they were made",
    schedule: "every 1h",
    service: "platform/files",
  },
  {
    name: "files-notice-hold-sweep",
    title:
      "Hold family-visible copies of staff photos not cleared for families (notice, replaced, left, withdrawn); restore them when cleared",
    schedule: "every 5m",
    service: "platform/files",
  },
  {
    name: "files-object-cleanup",
    title: "Retry object removals that failed, and flag the stuck ones",
    schedule: "every 1h",
    service: "platform/files",
  },
  {
    name: "files-scan-sweep",
    title: "Read virus-scan verdicts for queued uploads; alert when one is overdue",
    schedule: "every 1m",
    service: "platform/files",
  },
  {
    name: "files-staff-photo-hash-backfill",
    title:
      "Hash staff official photos that have no content hash yet; delete hashes of uploads never attached",
    schedule: "every 15m",
    service: "platform/files",
  },
  {
    name: "finance-deliver",
    title: "Deliver finance's pending audit events and ledger postings",
    schedule: "every 5m",
    service: "pay/finance",
  },
  {
    name: "finance-job-inputs-sweep",
    title: "Delete queued-job input (may hold personal data) a day after its last use",
    schedule: "every 1h",
    service: "pay/finance",
  },
  {
    name: "finance-retention-sweep",
    title:
      "Purge an erased academy's payroll and expense records once retention.financial.years have passed since the end of each record's VAT period",
    schedule: "every 24h",
    service: "pay/finance",
  },
  {
    name: "frontdesk-visitor-retention",
    title: "Redact visitor names 30 days after sign-out",
    schedule: "30 2 * * *",
    service: "desk/front-desk",
  },
  {
    name: "iam-dsl-nomination-expiry-sweep",
    title:
      "Close safeguarding lead requests that ran out after 7 days and tell the person who asked",
    schedule: "every 1h",
    service: "platform/iam",
  },
  {
    name: "iam-grant-outbox-relay",
    title: "Relay iam's grant-changed events left in the outbox",
    schedule: "every 1m",
    service: "platform/iam",
  },
  {
    name: "iam-invite-reminder-sweep",
    title: "Remind inviters and invitees once before a staff invite expires",
    schedule: "every 1h",
    service: "platform/iam",
  },
  {
    name: "iam-job-inputs-sweep",
    title: "Delete queued-job input (may hold personal data) a day after its last use",
    schedule: "every 1h",
    service: "platform/iam",
  },
  {
    name: "identity-account-merge-sweep",
    title: "Run approved account merges after their 72 hours, lapse old requests, drop old aliases",
    schedule: "every 15m",
    service: "id/identity",
  },
  {
    name: "identity-breach-recheck",
    title: "Re-check passwords accepted while the breach lookup was unavailable",
    schedule: "17 * * * *",
    service: "id/identity",
  },
  {
    name: "identity-erase-deleted-accounts",
    title: "Erase deleted accounts within 30 days of the deletion request",
    schedule: "3 * * * *",
    service: "id/identity",
  },
  {
    name: "identity-member-recovery",
    title: "Complete member recovery requests whose wait is over",
    schedule: "*/10 * * * *",
    service: "id/identity",
  },
  {
    name: "identity-oauth-purge",
    title: "Delete ended OAuth codes, tokens and grants, and unused registered clients",
    schedule: "27 3 * * *",
    service: "id/identity",
  },
  {
    name: "identity-pending-reconcile",
    title: "Re-publish email-verified for pending memberships of verified users",
    schedule: "41 * * * *",
    service: "id/identity",
  },
  {
    name: "identity-purge-data-exports",
    title: "Delete account data export files whose download link has expired",
    schedule: "23 3 * * *",
    service: "id/identity",
  },
  {
    name: "identity-purge-sign-in-residue",
    title: "Delete expired sign-in links, codes and Ops sign-in requests",
    schedule: "37 3 * * *",
    service: "id/identity",
  },
  {
    name: "identity-security-events-purge",
    title: "Purge security events older than two years",
    schedule: "every 24h",
    service: "id/identity",
  },
  {
    name: "identity-sso-domain-sweep",
    title: "Re-check single-sign-on email domains",
    schedule: "every 24h",
    service: "id/identity",
  },
  {
    name: "identity-verify-code-length",
    title: "Check the SMS Verify code length is six",
    schedule: "11 * * * *",
    service: "id/identity",
  },
  {
    name: "marketing-boost-sync",
    title: "Boost: pause adverts whose switch or add-on ended, end finished boosts, refresh counts",
    schedule: "every 1h",
    service: "academorix/marketing",
  },
  {
    name: "marketing-crm-leads-sync",
    title: "Send website leads to the Twenty CRM (retry with backoff + 30-day purge)",
    schedule: "every 5m",
    service: "academorix/marketing",
  },
  {
    name: "marketing-dispatch",
    title: "Send due marketing campaigns (quiet hours, caps, per-tenant batches)",
    schedule: "every 1m",
    service: "academorix/marketing",
  },
  {
    name: "marketing-job-inputs-sweep",
    title: "Delete queued-job input (may hold personal data) a day after its last use",
    schedule: "every 1h",
    service: "academorix/marketing",
  },
  {
    name: "marketing-site-downloads-sweep",
    title: "Website downloads: delete PDFs no website document has used for 30 days",
    schedule: "every 1h",
    service: "academorix/marketing",
  },
  {
    name: "marketing-site-forms-sweep",
    title: "Website forms: delete unconfirmed requests after 24 hours, batch the staff notice",
    schedule: "every 5m",
    service: "academorix/marketing",
  },
  {
    name: "marketing-site-images-sweep",
    title: "Website pictures: re-read photo consent, delete withdrawn and long-unused pictures",
    schedule: "every 1h",
    service: "academorix/marketing",
  },
  {
    name: "marketing-site-post-check",
    title: "Website: mark social post cards whose post is gone",
    schedule: "30 3 * * *",
    service: "academorix/marketing",
  },
  {
    name: "marketing-site-schedules",
    title: "Website: publish what was scheduled for now",
    schedule: "every 1m",
    service: "academorix/marketing",
  },
  {
    name: "marketing-website-leads-retry",
    title: "Email website form submissions the landing could not deliver (retry + 30-day purge)",
    schedule: "every 5m",
    service: "academorix/marketing",
  },
  {
    name: "marketing-widget-connect-sweep",
    title: "Website widget connect: delete requests that ended a day ago",
    schedule: "every 24h",
    service: "academorix/marketing",
  },
  {
    name: "marketing-widget-keys-sweep",
    title: "Website widget keys: delete keys stopped 90 days ago and old usage counts",
    schedule: "every 24h",
    service: "academorix/marketing",
  },
  {
    name: "mediaday-meter-jobs",
    title: "Media day: charge unmetered portraits",
    schedule: "every 10m",
    service: "showcase/mediaday",
  },
  {
    name: "mediaday-run-jobs",
    title: "Media day: run queued portrait jobs",
    schedule: "every 1m",
    service: "showcase/mediaday",
  },
  {
    name: "medical-alert-flag-republish",
    title:
      "Medical alert flag: republish records still on an older rule (emergency information only)",
    schedule: "15 * * * *",
    service: "care/medical",
  },
  {
    name: "medical-clearance-lifecycle",
    title:
      "Medical clearances: expiry reminders (30 / 14 / 7 / 0 days) and the lapse to ineligible",
    schedule: "30 4 * * *",
    service: "care/medical",
  },
  {
    name: "messaging-inbound-replay",
    title: "Replay inbound replies held while messaging was closed, once it is open again",
    schedule: "every 5m",
    service: "academorix/messaging",
  },
  {
    name: "messaging-retention",
    title: "Purge messages past retention (7 years with a minor, 2 years otherwise)",
    schedule: "30 3 * * *",
    service: "academorix/messaging",
  },
  {
    name: "notifications-background-jobs",
    title: "Background jobs: resume a queued import / export whose worker stopped, or fail it",
    schedule: "every 1m",
    service: "platform/notifications",
  },
  {
    name: "notifications-betterstack-heartbeat",
    title:
      "Better Stack heartbeat: ping when deliveries are flowing (nothing stuck over 10 minutes)",
    schedule: "every 5m",
    service: "platform/notifications",
  },
  {
    name: "notifications-deliveries",
    title:
      "Send due / deferred notifications, retry failed deliveries, release scheduled announcements",
    schedule: "every 1m",
    service: "platform/notifications",
  },
  {
    name: "notifications-digests",
    title: "Send daily digests at each recipient's digest time",
    schedule: "every 15m",
    service: "platform/notifications",
  },
  {
    name: "notifications-whatsapp-templates",
    title: "Sync WhatsApp template approval status from Meta",
    schedule: "every 1h",
    service: "platform/notifications",
  },
  {
    name: "notifications-workflows",
    title: "Run due workflow steps: WhatsApp receipt timeouts, SMS / email fallback, retries",
    schedule: "every 1m",
    service: "platform/notifications",
  },
  {
    name: "ocr-sweep",
    title: "Document scans: expire stale reviews and purge extracted values past retention",
    schedule: "45 3 * * *",
    service: "platform/ocr",
  },
  {
    name: "ops-bootstrap",
    title:
      "Add the first Ops operators from the OpsBootstrapOperators secret (once, on an empty roster)",
    schedule: "every 10m",
    service: "platform/support",
  },
  {
    name: "oversight-answer-media-purge",
    title: "Oversight: delete video and voice answers past their retention",
    schedule: "15 3 * * *",
    service: "oversight/oversight",
  },
  {
    name: "oversight-device-key-purge",
    title: "Oversight: delete inspectors' device keys past their last usable day",
    schedule: "45 3 * * *",
    service: "oversight/oversight",
  },
  {
    name: "oversight-figures",
    title: "Oversight: work out every authority's figures from its register",
    schedule: "every 1h",
    service: "oversight/oversight",
  },
  {
    name: "payroll-deliver",
    title: "Deliver payroll's pending audit events and ledger postings",
    schedule: "every 5m",
    service: "workforce/payroll",
  },
  {
    name: "payroll-retention-sweep",
    title:
      "Purge an erased academy's pay runs and pay profiles once retention.financial.years have passed since the end of each record's VAT period",
    schedule: "every 24h",
    service: "workforce/payroll",
  },
  {
    name: "people-athlete-handover",
    title: "Tell athletes and guardians 30 days before 18, and hand the account over on the day",
    schedule: "every 1h",
    service: "academorix/people",
  },
  {
    name: "people-consent-legacy-export",
    title: "Hand staff-recorded consents to the Consent Centre as legacy paper records (once each)",
    schedule: "every 5m",
    service: "academorix/people",
  },
  {
    name: "people-enrollment-sweep",
    title: "Expire place offers, auto-offer freed places, complete due transfers",
    schedule: "every 5m",
    service: "academorix/people",
  },
  {
    name: "people-facts-sweep",
    title:
      "Republish athlete snapshots (photo consent, name, status) that were committed but not published",
    schedule: "every 2m",
    service: "academorix/people",
  },
  {
    name: "people-job-inputs-sweep",
    title: "Delete queued-job input (may hold personal data) a day after its last use",
    schedule: "every 1h",
    service: "academorix/people",
  },
  {
    name: "people-registration-kit-relay",
    title:
      "Put back kit of declined or withdrawn registrations; retry, then alert on a dead letter",
    schedule: "every 1m",
    service: "academorix/people",
  },
  {
    name: "people-return-hold-address-key-purge",
    title: "Clear guardian return-hold address keys 12 months after the hold opened",
    schedule: "40 2 * * *",
    service: "academorix/people",
  },
  {
    name: "people-website-leads-purge",
    title: "Delete unconverted website leads after 12 months",
    schedule: "30 2 * * *",
    service: "academorix/people",
  },
  {
    name: "person-registry-link-expiry",
    title: "Expire Academorix ID link requests unanswered for 14 days",
    schedule: "15 3 * * *",
    service: "id/person-registry",
  },
  {
    name: "reports-digests",
    title: "Send scheduled report digests",
    schedule: "every 15m",
    service: "academorix/reports",
  },
  {
    name: "reports-job-inputs-sweep",
    title: "Delete queued-job input (may hold personal data) a day after its last use",
    schedule: "every 1h",
    service: "academorix/reports",
  },
  {
    name: "reports-weekly-digests",
    title: "Weekly digests (academy day + hour, default Sunday 18:00): staff and families",
    schedule: "every 1h",
    service: "academorix/reports",
  },
  {
    name: "safety-credential-expiry",
    title: "Staff credentials: expiry reminders (30 / 14 / 7 / 0 days) and assignment blocking",
    schedule: "0 4 * * *",
    service: "care/safety",
  },
  {
    name: "safety-dsl-rota-check",
    title:
      "Safeguarding lead rota: repair it from iam's dsl grants and alert Ops on any drift (counts only)",
    schedule: "every 15m",
    service: "care/safety",
  },
  {
    name: "safety-dsl-rota-delivery-check",
    title:
      "DSL rota delivery: log when grant changes wait over 10 min or dead-letter (counts only)",
    schedule: "every 1m",
    service: "care/safety",
  },
  {
    name: "safety-emergency-betterstack-heartbeat",
    title:
      "Better Stack heartbeat: ping when emergency alerts can fan out (nothing stuck over 2 minutes)",
    schedule: "every 5m",
    service: "care/safety",
  },
  {
    name: "safety-emergency-sweep",
    title:
      "Emergency alerts: stage the hand-off again for sends that were interrupted, page on-call when one gives up",
    schedule: "every 1m",
    service: "care/safety",
  },
  {
    name: "safety-late-pickups",
    title: "Late pickup: children still waiting after their session ended (count only)",
    schedule: "every 5m",
    service: "care/safety",
  },
  {
    name: "safety-no-lead-reminder",
    title:
      "Safeguarding: tell owners and admins a case has no safeguarding lead (no detail, daily at 07:00 UTC; hourly retry after a failed run)",
    schedule: "0 * * * *",
    service: "care/safety",
  },
  {
    name: "safety-retention-sweep",
    title: "Purge sealed safeguarding cases once the child is 25 and retention.safeguarding ends",
    schedule: "every 24h",
    service: "care/safety",
  },
  {
    name: "scheduling-coach-reminders",
    title: "Coach session reminders and RSVP summaries, at each coach's own lead",
    schedule: "every 15m",
    service: "academorix/scheduling",
  },
  {
    name: "scheduling-smart-rsvp-reminders",
    title: "Smart RSVP reminder: regular attendees who haven't answered, once per session",
    schedule: "every 15m",
    service: "academorix/scheduling",
  },
  {
    name: "scheduling-waitlist-offers",
    title: "Lapse expired waitlist offers and offer freed places",
    schedule: "every 5m",
    service: "academorix/scheduling",
  },
  {
    name: "showcase-handoffs",
    title: "Showcase: take-down hand-offs",
    schedule: "every 15m",
    service: "comms/showcase",
  },
  {
    name: "showcase-retention",
    title: "Showcase: retention",
    schedule: "40 3 * * *",
    service: "comms/showcase",
  },
  {
    name: "showcase-run-jobs",
    title: "Showcase: render queued jobs",
    schedule: "every 1m",
    service: "comms/showcase",
  },
  {
    name: "showcase-takedown",
    title: "Showcase: take-down sweep",
    schedule: "every 5m",
    service: "comms/showcase",
  },
  {
    name: "skills-clip-retention",
    title: "Skills challenges: purge raw clips after the academy's retention (30 days at most)",
    schedule: "25 3 * * *",
    service: "vision/video-analysis",
  },
  {
    name: "studio-event-map-retention",
    title: "Shot & event maps: delete events past each academy's retention window",
    schedule: "20 3 * * *",
    service: "studio/studio",
  },
  {
    name: "support-api-request-log-retention",
    title: "Drop API key request log rows older than 90 days",
    schedule: "35 3 * * *",
    service: "platform/support",
  },
  {
    name: "support-app-request-mail",
    title: "Mail app requests from the Apps store that the support mailbox does not have yet",
    schedule: "every 15m",
    service: "platform/support",
  },
  {
    name: "support-app-request-retention",
    title: "Delete app requests older than 90 days",
    schedule: "40 3 * * *",
    service: "platform/support",
  },
  {
    name: "support-grant-expiry",
    title: "Expire support access grants, end their sessions and notify the grantor",
    schedule: "every 5m",
    service: "platform/support",
  },
  {
    name: "support-health-sample",
    title: "Keep an hourly sample of the platform health counts for the ops dashboard",
    schedule: "every 1h",
    service: "platform/support",
  },
  {
    name: "tenancy-custom-domain-health",
    title: "Check that live custom domains still have their records and certificate",
    schedule: "0 2 * * *",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-custom-domain-sweep",
    title: "Re-check custom domains that aren't live yet",
    schedule: "every 5m",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-demo-seed-recover",
    title: "Republish a lost demo-world seed step (up to 4 times) before the run reads interrupted",
    schedule: "every 5m",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-dunning-sweep",
    title: "Apply automatic read-only / suspended stages to unpaid academies",
    schedule: "every 1h",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-erasure-certificate-sweep",
    title: "Issue missed certificates of erasure and delete those past their audit retention",
    schedule: "every 24h",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-erasure-sweep",
    title: "Publish erasure `due` once a closing academy's grace period ends",
    schedule: "every 1h",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-erasure-tombstone-sweep",
    title: "Replay erasure for academies a restored backup brought back; drop expired tombstones",
    schedule: "every 24h",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-founding-notice-sweep",
    title: "Founding academies: notice of the first charge before the free months end",
    schedule: "every 1h",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-job-inputs-sweep",
    title: "Delete queued-job input (may hold personal data) a day after its last use",
    schedule: "every 1h",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-org-owner-backfill",
    title: "Organisations with no member: the user owning every academy becomes owner",
    schedule: "every 6h",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-org-rollups",
    title: "Organisation home: refresh dirty and hour-old academy roll-ups",
    schedule: "every 10m",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-realm-host-sweep",
    title: "Re-check organization and authority sign-in hosts",
    schedule: "every 24h",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-requirements-adopt",
    title: "Requirements: hand the old review items to the one register",
    schedule: "*/10 * * * *",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-staff-photo-leaver-check",
    title: "Take down leavers' staff photos a lost event missed; alert Ops (counts only)",
    schedule: "every 15m",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-staff-photo-purge",
    title: "Delete official photos of people who left 30 days ago",
    schedule: "every 6h",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-staff-transfer-sweep",
    title: "Complete approved staff transfers on their effective date",
    schedule: "every 1h",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-trial-sweep",
    title: "Trial reminders on day 10 and 14; read-only after day 15",
    schedule: "every 1h",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-type-modules-move",
    title: "Business type: move config's overrides of true into each academy's added modules, once",
    schedule: "every 10m",
    service: "platform/tenancy",
  },
  {
    name: "tenancy-workflows",
    title: "Run due workflow steps: scope-node provisioning, retries, crashed-worker leases",
    schedule: "every 1m",
    service: "platform/tenancy",
  },
  {
    name: "verification-evidence-retention",
    title: "Identity checks: delete provider-held evidence past its retention deadline",
    schedule: "30 3 * * *",
    service: "platform/verification",
  },
  {
    name: "video-allowance-reservation-expiry",
    title: "Give back Video Analytics reservations a lost job never settled or released",
    schedule: "every 1h",
    service: "vision/video-allowance",
  },
  {
    name: "video-allowance-usage-retention",
    title: "Delete Video Analytics job rows past the academy's AI usage retention period",
    schedule: "10 4 * * *",
    service: "vision/video-allowance",
  },
  {
    name: "video-batch-poll",
    title: "Video analysis: reconcile remote jobs (timeouts, lost callbacks, leftover outputs)",
    schedule: "every 10m",
    service: "vision/video-analysis",
  },
  {
    name: "video-highlights-retention",
    title: "Video highlights: delete reels after the season ends",
    schedule: "45 3 * * *",
    service: "vision/video-analysis",
  },
  {
    name: "video-raw-retention",
    title: "Video analysis: purge raw match video 30 days after upload",
    schedule: "15 3 * * *",
    service: "vision/video-analysis",
  },
  {
    name: "video-season-reel-retention",
    title: "Season reels: delete 60 days after the season ends",
    schedule: "55 3 * * *",
    service: "vision/video-analysis",
  },
  {
    name: "video-tracking-tick",
    title: "Video analysis: move tracking files on (rewrites owed, recomputes, retention)",
    schedule: "every 10m",
    service: "vision/video-analysis",
  },
  {
    name: "video-trial-retention",
    title: "Trial-day video: delete trialists' clips and stats after the trial closes",
    schedule: "55 3 * * *",
    service: "vision/video-analysis",
  },
  {
    name: "wearables-webhook-reconcile",
    title: "Footbar: import sessions whose stale webhook deliveries were dropped",
    schedule: "40 3 * * *",
    service: "academorix/wearables",
  },
  {
    name: "webhooks-purge-deliveries",
    title: "Webhooks: delete delivery-log rows older than 30 days",
    schedule: "45 3 * * *",
    service: "platform/webhooks",
  },
  {
    name: "website-content-counts-retention",
    title: "Purge website redirect and fallback counters older than 90 days",
    schedule: "20 3 * * *",
    service: "sites/website",
  },
  {
    name: "website-publish-due-pages",
    title: "Publish the website pages that were scheduled",
    schedule: "every 1m",
    service: "sites/website",
  },
  {
    name: "workforce-handover-retention",
    title: "Shift handovers: delete 90 days after they were written",
    schedule: "35 3 * * *",
    service: "workforce/workforce",
  },
  {
    name: "workforce-status-sweep",
    title: "Workforce: clear staff status words past their end",
    schedule: "every 10m",
    service: "workforce/workforce",
  },
];
