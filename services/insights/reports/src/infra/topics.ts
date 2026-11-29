import { Topic } from "encore.dev/pubsub";

import type { JobRequestedV1 } from "../../../../lib/queued-jobs";

/*
 * `reports.report-digest-requested` v1 — the notification intent for one scheduled report
 * digest to one recipient (the `report-digest` e-mail template). Emitted by the schedule cron
 * after re-checking the recipient's permissions at send time. The notifications service
 * (agent-be-money) renders and delivers it; `csv` is present only when the recipient may
 * export. Delivery is "waiting_on_provider" until Resend is wired.
 */
export interface ReportDigestRequestedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  scheduleId: string;
  recipient: { userId: string; name: string; email: string };
  reportTitle: string;
  scopeLabel: string;
  periodLabel: string;
  highlights: { label: string; value: string; tone: string | null }[];
  preview: { columns: string[]; rows: string[][] };
  totalRows: number;
  reportUrl: string;
  csv: { filename: string; csv: string; rows: number } | null;
  occurredAt: string;
}

export const reportDigestRequested = new Topic<ReportDigestRequestedV1>("report-digest-requested", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `reports.weekly-digest-requested` v1 (spec 057 V.42) — one member's branded weekly digest:
 * `staff` (owner / admin / coach: attendance, at-risk, next week, sign-ups, money when they may
 * see it) or `family` (payments due, next week's sessions for their children). The
 * notifications service renders it with the `report-digest` template and skips a member who
 * turned announcement e-mails off (the opt-out).
 */
export interface WeeklyDigestRequestedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  audience: "staff" | "family";
  recipient: { userId: string; name: string; email: string };
  title: string;
  scopeLabel: string;
  periodLabel: string;
  highlights: { label: string; value: string; tone: string | null }[];
  preview: { columns: string[]; rows: string[][] };
  totalRows: number;
  url: string;
  occurredAt: string;
}

export const weeklyDigestRequested = new Topic<WeeklyDigestRequestedV1>("weekly-digest-requested", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `reports-job-requested` v1 (row 20.14) — a member asked for a report export; the request returned at once and
 * reports's own worker (`api.ts`) builds the file in the background as that member (their
 * AuthData, captured server-side at request time — never request input), then finishes the
 * notifications job with the file. The export's parameters are not in the message: they wait in
 * reports's cache until the worker claims them. Internal to reports: no other subscriber.
 *
 * @internal-job — only this service publishes and subscribes; exempt from event versioning.
 */
export const reportsJobRequested = new Topic<JobRequestedV1>("reports-job-requested", {
  deliveryGuarantee: "at-least-once",
});
