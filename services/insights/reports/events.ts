import { Topic } from "encore.dev/pubsub";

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
