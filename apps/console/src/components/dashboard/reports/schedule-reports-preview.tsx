import { useReportDigestPreview } from "@academorix/api/react";
import type { ReportScheduleId } from "@academorix/domain";
import { Envelope } from "@gravity-ui/icons";

import { PageState } from "@/components/platform/page-states";
import { Notice } from "@/components/platform/notice";
import { useT } from "@/components/i18n/i18n";

/*
 * What the next email of a schedule would hold (R1-76), for its first recipient: the report, its
 * scope, the headline figures, how many rows the table has and whether the CSV is attached or
 * linked. Counts and headline figures only: the rows themselves are never drawn here, and nothing
 * is sent. While delivery waits on the email provider, the section says so first.
 */

export function ScheduleDigestPreview({
  scheduleId,
  recipientName,
}: {
  scheduleId: ReportScheduleId;
  /** The first recipient's name, when the schedule's list has it. */
  recipientName?: string;
}) {
  const t = useT();
  const preview = useReportDigestPreview(scheduleId);
  const d = preview.data;
  return (
    <PageState error={preview.error} isPending={!d} onRetry={() => void preview.refetch()} rows={3}>
      {d ? (
        <div className="space-y-3">
          {d.delivery === "waiting_on_provider" ? (
            <Notice kind="info">{t("console.ops.reports.schedule.waitingBody")}</Notice>
          ) : null}
          <div className="space-y-2 type-small">
            <p className="inline-flex items-center gap-1.5 font-semibold">
              <Envelope aria-hidden className="size-4" />
              {d.reportTitle}
            </p>
            <p className="text-muted">{d.scopeLabel}</p>
            {recipientName ? (
              <p className="text-muted">
                {t("console.ops.reports.schedule.previewFor", { name: recipientName })}
              </p>
            ) : null}
          </div>
          <dl className="type-small grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
            {d.highlights.map((h) => (
              <div key={h.label} className="flex min-w-0 items-baseline justify-between gap-3">
                <dt className="min-w-0 text-muted">{h.label}</dt>
                <dd className="type-data shrink-0 tabular-nums">{h.value}</dd>
              </div>
            ))}
          </dl>
          <p className="type-small text-muted">
            {t("console.ops.reports.schedule.previewRows", { count: d.totalRows })}
            {" · "}
            {d.csv
              ? t("console.ops.reports.home.csvAttached")
              : t("console.ops.reports.schedule.linksInstead")}
          </p>
        </div>
      ) : null}
    </PageState>
  );
}
