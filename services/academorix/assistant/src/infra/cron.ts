// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { purgeConnectorGrantsDaily } from "../modules/connectors/actions/connectors.action";
import { purgeOldMatchReportsDaily } from "../modules/data_lifecycle/actions/match-report-retention.action";
import { purgeOldPromptsDaily } from "../modules/data_lifecycle/actions/retention.action";
import { purgeOldStoryDraftsDaily } from "../modules/data_lifecycle/actions/stories-retention.action";
import { purgeOldThreadsDaily } from "../modules/data_lifecycle/actions/thread-retention.action";
import { purgeOldDraftsDaily } from "../modules/drafts/actions/drafts.action";
import { purgeOldWorkflowRunsDaily } from "../modules/workflows/actions/api.action";
import { runCoachBriefDaily, runFamilyWeekly } from "../modules/workflows/actions/runner.action";

/** AI drafts are kept 90 days (apps/academorix/docs/src/internal/standards/AI.md §2.10); their feedback goes with them. */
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
