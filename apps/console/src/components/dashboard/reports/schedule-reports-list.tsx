import type { ReportScheduleView } from "@academorix/api";
import {
  useReportDigestPreview,
  useReportSchedules,
  useSaveReportSchedule,
} from "@academorix/api/react";
import { CircleCheck, CirclePause, TriangleExclamation } from "@gravity-ui/icons";
import { useMemo } from "react";
import { useNavigate } from "react-router";

import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { StatusChip } from "@/components/platform/status";
import { useI18n } from "@/components/i18n/i18n";

import { ResourceTable, useResource, type ResourceColumn, type RowAction } from "../crud";
import { formatDate } from "../format";
import { useReportsCan } from "./kit";
import { ScheduleRecipients } from "./schedule-reports-recipients";
import {
  lastRunKind,
  scheduleStatus,
  toggleInput,
  weekdayNames,
  whenParts,
} from "./schedule-reports-model";

/*
 * Scheduled reports (R1-76): the schedules as a list. A row opens the schedule drawer. Pause
 * switches one off at once; Resume asks first, naming who receives it from the next run, because
 * it reaches people. Deleting a schedule waits on the service (only the saved report's removal
 * takes its schedules with it), so Pause is how one stops. The "when" is worded here from the
 * schedule's own fields, never from the server's English summary.
 */

export function ScheduleReportsList() {
  const { t, format, formatLocale } = useI18n();
  const can = useReportsCan();
  const navigate = useNavigate();
  const q = useReportSchedules();
  const save = useSaveReportSchedule();
  const weekdays = useMemo(() => weekdayNames(formatLocale), [formatLocale]);

  // Delivery waits on the provider for the whole academy, not one schedule: one digest preview,
  // from the server, tells it for the page.
  const probe = useReportDigestPreview(can.schedule ? (q.data?.[0]?.id ?? null) : null);
  const waiting = probe.data?.delivery === "waiting_on_provider";

  const schedules = useResource<ReportScheduleView>({
    noun: t("console.ops.reports.schedule.noun"),
    plural: t("console.ops.reports.home.schedulesTitle"),
    list: q,
  });

  const whenText = (s: ReportScheduleView) => {
    const p = whenParts(s, weekdays, formatLocale);
    return t(
      p.cadence === "weekly"
        ? "console.ops.reports.schedule.when.weekly"
        : "console.ops.reports.schedule.when.monthly",
      { day: p.day, time: p.time },
    );
  };
  const names = (s: ReportScheduleView) =>
    new Intl.ListFormat(formatLocale, { type: "conjunction" }).format(
      s.recipients.map((r) => r.name),
    );

  const setActive = async (s: ReportScheduleView, active: boolean) => {
    try {
      await save.mutateAsync(toggleInput(s, active));
      notify.success(
        active
          ? t("console.ops.reports.schedule.resumed")
          : t("console.ops.reports.schedule.paused"),
      );
    } catch (e) {
      notify.apiError(e);
    }
  };

  const columns: readonly ResourceColumn<ReportScheduleView>[] = [
    {
      id: "report",
      header: t("console.ops.reports.schedule.report"),
      isPrimary: true,
      sortable: true,
      value: (s) => s.reportName,
      cell: (s) => <span className="font-medium">{s.reportName}</span>,
    },
    {
      id: "when",
      header: t("console.ops.reports.schedule.whenColumn"),
      sortable: false,
      card: "subtitle",
      value: whenText,
      cell: whenText,
    },
    {
      id: "recipients",
      header: t("console.ops.reports.home.recipients"),
      sortable: true,
      card: "field",
      minWidth: 200,
      value: (s) => s.recipients.length,
      cell: (s) => <ScheduleRecipients recipients={s.recipients} />,
    },
    {
      id: "csv",
      header: t("console.ops.reports.schedule.attach"),
      sortable: true,
      card: "field",
      value: (s) => (s.attachCsv ? 1 : 0),
      cell: (s) =>
        s.attachCsv ? t("console.ops.reports.schedule.yes") : t("console.ops.reports.schedule.no"),
    },
    {
      id: "last",
      header: t("console.ops.reports.schedule.lastRun"),
      sortable: true,
      card: "field",
      value: (s) => s.lastRunAt,
      cell: (s) => {
        const kind = lastRunKind(s);
        if (kind === "never" || !s.lastRunAt)
          return <span className="text-muted">{t("console.ops.reports.schedule.neverRun")}</span>;
        return (
          <span className="flex flex-col items-start gap-1">
            {kind === "sent" ? (
              <StatusChip
                icon={CircleCheck}
                label={t("console.ops.reports.schedule.sent")}
                tone="success"
              />
            ) : (
              <StatusChip
                icon={TriangleExclamation}
                label={t("console.ops.reports.schedule.notSent")}
                tone="warning"
              />
            )}
            <time className="type-small text-muted" dateTime={s.lastRunAt}>
              {formatDate(s.lastRunAt.slice(0, 10))}
            </time>
          </span>
        );
      },
    },
    {
      id: "status",
      header: t("console.ops.reports.schedule.status"),
      sortable: true,
      card: "status",
      value: (s) => (s.active ? 1 : 0),
      cell: (s) => {
        const st = scheduleStatus(s);
        return (
          <span className="flex flex-col items-start gap-1">
            {st.kind === "active" ? (
              <StatusChip
                icon={CircleCheck}
                label={t("console.ops.reports.home.active")}
                tone="success"
              />
            ) : (
              <StatusChip
                icon={CirclePause}
                label={t("console.ops.reports.home.paused")}
                tone="warning"
              />
            )}
            {st.nextRunAt ? (
              <time className="type-small text-muted" dateTime={st.nextRunAt}>
                {t("console.ops.reports.home.next", { time: format.dateTime(st.nextRunAt) })}
              </time>
            ) : null}
          </span>
        );
      },
    },
  ];

  const rowActions: readonly RowAction<ReportScheduleView>[] = can.schedule
    ? [
        {
          id: "edit",
          label: t("console.ops.reports.schedule.edit"),
          onAction: (s) => void navigate(`/reports/schedules/${s.id}`),
        },
        {
          id: "pause",
          label: t("console.ops.reports.schedule.pause"),
          isAvailable: (s) => s.active,
          onAction: (s) => setActive(s, false),
        },
        {
          id: "resume",
          label: t("console.ops.reports.schedule.resume"),
          isAvailable: (s) => !s.active,
          confirm: (s) => ({
            title: t("console.ops.reports.schedule.resumeTitle", { name: s.reportName }),
            body: t("console.ops.reports.schedule.resumeBody", {
              count: s.recipients.length,
              names: names(s),
            }),
            confirmLabel: t("console.ops.reports.schedule.resume"),
            tone: "default",
          }),
          onAction: (s) => setActive(s, true),
        },
      ]
    : [];

  return (
    <div className="space-y-4">
      {waiting ? (
        <Notice kind="info" title={t("console.ops.reports.schedule.waitingTitle")}>
          {t("console.ops.reports.schedule.waitingBody")}
        </Notice>
      ) : null}
      <ResourceTable
        ariaLabel={t("console.ops.reports.home.schedulesTitle")}
        columns={columns}
        csvFilename="report-schedules"
        empty={{
          title: t("console.ops.reports.home.noSchedules"),
          description: t("console.ops.reports.home.noSchedulesWhy"),
        }}
        getRowId={(s) => s.id}
        resource={schedules}
        rowActions={rowActions}
        onView={can.schedule ? (s) => void navigate(`/reports/schedules/${s.id}`) : undefined}
      />
    </div>
  );
}
