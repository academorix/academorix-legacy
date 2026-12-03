// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { sweepApprovalSetsHourly } from "../modules/ai_consent/functions/approvals/api";
import { sweepOutsideApprovalsHourly } from "../modules/ai_consent/functions/approvals/outside-api";
import {
  purgeOldBriefRunsDaily,
  runMorningBriefsQuarterly,
} from "../modules/ai_consent/functions/brief/runner";
import { pollAssistantEmail } from "../modules/ai_consent/functions/channels/email";
import { purgeChannelLinksDaily } from "../modules/ai_consent/functions/consent-channels";
import { purgeConnectorGrantsDaily } from "../modules/connectors/actions/connectors.action";
import { purgeOldMatchReportsDaily } from "../modules/data_lifecycle/actions/match-report-retention.action";
import { purgeOldPromptsDaily } from "../modules/data_lifecycle/actions/retention.action";
import { purgeOldStoryDraftsDaily } from "../modules/data_lifecycle/actions/stories-retention.action";
import { purgeOldThreadsDaily } from "../modules/data_lifecycle/actions/thread-retention.action";
import { purgeOldDraftsDaily } from "../modules/drafts/actions/drafts.action";
import { purgeOldWorkflowRunsDaily } from "../modules/workflows/actions/api.action";
import { runCoachBriefDaily, runFamilyWeekly } from "../modules/workflows/actions/runner.action";

/** AI drafts are kept 90 days (apps/academorix/docs/src/internal/standards/ai.md §2.10); their feedback goes with them. */
export const _draftRetention = new CronJob("assistant-draft-retention", {
  title: "Purge AI drafts older than 90 days",
  schedule: "45 3 * * *",
  endpoint: purgeOldDraftsDaily,
});

/** Saved chat prompts are kept 90 days (DPIA C7). */
export const _promptRetention = new CronJob("assistant-prompt-retention", {
  title: "Purge saved AI chat prompts older than 90 days",
  schedule: "50 3 * * *",
  endpoint: purgeOldPromptsDaily,
});

/** Saved conversations are kept 90 days after their last message (threads.ts). */
export const _threadRetention = new CronJob("assistant-thread-retention", {
  title: "Purge saved AI conversations idle for more than 90 days",
  schedule: "55 3 * * *",
  endpoint: purgeOldThreadsDaily,
});

/**
 * Scheduled AI workflows (plan 2026-11-11 item 9). Each run does nothing in an academy whose
 * `ai.workflows.*` flag is off (the default everywhere) or for a member who has not opted in.
 */
export const _coachBrief = new CronJob("assistant-coach-brief", {
  title: "Academorix AI: coach morning brief (opted-in coaches, flag off by default)",
  schedule: "0 4 * * *",
  endpoint: runCoachBriefDaily,
});

export const _familyWeekly = new CronJob("assistant-family-weekly", {
  title: "Academorix AI: family weekly summary (opted-in guardians, flag off by default)",
  schedule: "0 15 * * 0",
  endpoint: runFamilyWeekly,
});

/**
 * The morning brief (brief/runner.ts, ACA-2736): every 15 minutes, the members whose chosen time
 * has come in their own time zone. Does nothing in an academy whose `ai.morningBrief` is off (the
 * default everywhere) or for a member who has not switched it on.
 */
export const _morningBrief = new CronJob("assistant-morning-brief", {
  title: "Academorix AI: morning brief at each member's chosen time (opt-in, flag off by default)",
  every: "15m",
  endpoint: runMorningBriefsQuarterly,
});

/** Morning brief run rows (ids, a date, a reason word, the opt-out hash) are kept 90 days. */
export const _briefRunRetention = new CronJob("assistant-brief-run-retention", {
  title: "Purge morning brief run records older than 90 days",
  schedule: "56 3 * * *",
  endpoint: purgeOldBriefRunsDaily,
});

/** Workflow run rows (ids, a period and a reason word) are kept 90 days. */
export const _workflowRunRetention = new CronJob("assistant-workflow-run-retention", {
  title: "Purge AI workflow run records older than 90 days",
  schedule: "58 3 * * *",
  endpoint: purgeOldWorkflowRunsDaily,
});

/**
 * Outside assistant consents (connectors.ts): a grant stops working at its expiry (90 days) or
 * revocation; the row is deleted 30 days later.
 */
export const _connectorGrantExpiry = new CronJob("assistant-connector-expiry", {
  title: "Purge outside assistant consents 30 days after they expired or were revoked",
  schedule: "40 3 * * *",
  endpoint: purgeConnectorGrantsDaily,
});

/**
 * Approval controls in chat apps (approvals/api.ts, ACA-2724): a set's preview is kept only while
 * the set is open (15 minutes at most); the row is deleted 30 days after it expired.
 */
export const _approvalSetSweep = new CronJob("assistant-approval-set-sweep", {
  title: "Clear expired AI approval previews and purge approval sets 30 days after expiry",
  every: "1h",
  endpoint: sweepApprovalSetsHourly,
});

/**
 * Chat channel links (consent-channels.ts, ACA-2755): a link stops carrying messages at its expiry
 * (90 days) or when it is revoked; the row is deleted 30 days later.
 */
export const _channelLinkExpiry = new CronJob("assistant-channel-link-expiry", {
  title: "Purge chat channel links 30 days after they expired or were revoked",
  schedule: "44 3 * * *",
  endpoint: purgeChannelLinksDaily,
});

/** Auto story drafts are kept 90 days after they were made (stories/retention.ts). */
export const _storyDraftRetention = new CronJob("assistant-story-draft-retention", {
  title: "Purge auto story drafts older than 90 days",
  schedule: "59 3 * * *",
  endpoint: purgeOldStoryDraftsDaily,
});

/**
 * Match reports (match-report-retention.ts): drafts and discarded reports 90 days after they were
 * made; approved reports on their `retain_until` (7 years from approval when they concern an
 * under-18, else 2; fixed at approval).
 */
export const _matchReportRetention = new CronJob("assistant-match-report-retention", {
  title:
    "Purge match report drafts after 90 days and approved reports after 7 years (2 if no child) from approval",
  schedule: "57 3 * * *",
  endpoint: purgeOldMatchReportsDaily,
});

export const _outsideApprovalSweep = new CronJob("assistant-outside-approval-sweep", {
  title: "Expire waiting outside assistant approvals and delete them 30 days later",
  schedule: "17 * * * *",
  endpoint: sweepOutsideApprovalsHourly,
});

/**
 * ACA-3137: the assistant's inbound email, read from the private bucket SES Mail Manager writes to
 * (in the configured self-host region), each object deleted after its parse. Every minute, so an email is still fresh
 * (five minutes) when it is read. Does nothing while `email.assistantInbound` is unset (everywhere
 * by default).
 */
export const _emailInbound = new CronJob("assistant-email-inbound", {
  title: "Academorix AI: read the assistant's inbound email from its bucket (off until configured)",
  every: "1m",
  endpoint: pollAssistantEmail,
});
