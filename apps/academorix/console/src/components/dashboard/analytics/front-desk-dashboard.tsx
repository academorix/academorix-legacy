import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { useFrontDeskToday, useReceptionBoard } from "@academorix/api/react";
import type { DashboardWidgetInstance } from "@academorix/domain";
import { useMemo } from "react";
import { Link } from "react-router";

import { useI18n } from "@/components/i18n/i18n";

import { useGetAppsCard } from "@/components/dashboard/apps/get-apps";
import { useAssistantContext } from "../assistant";
import { formatTime, formatWeekday } from "../format";
import { useFamiliesToChaseCard } from "../families/families-to-chase";
import { DashboardStudio, type DashboardWidget } from "../studio/dashboard-studio";
import { ErrorNote, PageHeader, Panel } from "../ui";
import { KpiStrip, KpiStripSkeleton } from "./kpi-strip";
import { MetricKpi } from "./metric-kpi";
import { useIsKiosk } from "../studio/kiosk-privacy";

/*
 * Home for the front desk: today only — sessions, arrivals, pick-ups and payments due —
 * then today's sessions with their arrival counts. The reception board does the work;
 * every tile opens it (or the invoices). Two widgets on Dashboard Studio (spec 051 §7).
 */

const link = "type-small text-link underline-offset-4 hover:underline";

const DEFAULT_LAYOUT: readonly DashboardWidgetInstance[] = [
  { id: "desk.kpis", span: 3 },
  { id: "desk.sessions", span: 3 },
];

export function FrontDeskDashboard() {
  const { t } = useI18n();
  // Decided once, before the body paints (dashboard-studio, first-run-model).
  const firstRun = [useFamiliesToChaseCard(), useGetAppsCard()];
  useAssistantContext({
    kind: "dashboard",
    recordId: null,
    label: t("console.analytics.desk.title"),
  });
  const widgets = useMemo<DashboardWidget[]>(
    () => [
      { id: "desk.kpis", label: t("console.analytics.desk.kpis"), render: () => <DeskKpis /> },
      {
        id: "desk.sessions",
        label: t("console.analytics.desk.todaySessions"),
        render: () => <DeskSessions />,
      },
    ],
    [t],
  );

  return (
    <DashboardStudio
      dashboardId="desk"
      defaults={DEFAULT_LAYOUT}
      header={(customize) => (
        <PageHeader
          actions={customize}
          description={formatWeekday(new Date())}
          title={t("console.analytics.desk.title")}
        />
      )}
      links={[{ id: "open", label: t("console.analytics.desk.openReception"), to: "/front-desk" }]}
      firstRun={firstRun}
      widgets={widgets}
    />
  );
}

function DeskKpis() {
  const { t } = useI18n();
  const q = useFrontDeskToday();
  // A wall is read by the room: no money on it (kiosk-model.ts).
  const kiosk = useIsKiosk();
  const d = q.data;
  if (q.isError)
    return (
      <Panel title={t("console.analytics.desk.kpis")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (!d) return <KpiStripSkeleton count={4} label={t("console.analytics.desk.kpis")} />;
  return (
    <KpiStrip label={t("console.analytics.desk.kpis")}>
      <MetricKpi
        detail={t("console.analytics.desk.expected", { count: d.expected })}
        href="/front-desk"
        label={t("console.analytics.desk.sessions")}
        value={d.sessions}
      />
      <MetricKpi
        detail={t("console.analytics.desk.ofExpected", { count: d.expected })}
        href="/front-desk"
        label={t("console.analytics.desk.checkedIn")}
        progress={d.expected ? d.checkedIn / d.expected : null}
        value={d.checkedIn}
      />
      <MetricKpi
        detail={t("console.analytics.desk.visitors", { count: d.visitorsOnSite })}
        href="/front-desk"
        label={t("console.analytics.desk.pickedUp")}
        value={d.pickedUp}
      />
      {d.paymentsDue && !kiosk ? (
        <MetricKpi
          currency={d.paymentsDue.currency}
          detail={
            d.paymentsDue.overdue
              ? t("console.analytics.desk.overdue", { count: d.paymentsDue.overdue })
              : t("console.analytics.desk.dueCount", { count: d.paymentsDue.today })
          }
          href="/finance/invoices"
          kind="money"
          label={t("console.analytics.desk.paymentsDue")}
          tone={d.paymentsDue.overdue ? "warning" : undefined}
          value={d.paymentsDue.todayMinor}
        />
      ) : null}
    </KpiStrip>
  );
}

function DeskSessions() {
  const { t } = useI18n();
  const board = useReceptionBoard();
  return (
    <Panel
      action={
        <Link className={link} to="/front-desk">
          {t("console.analytics.desk.openReception")}
        </Link>
      }
      bodyClassName="pb-2"
      title={t("console.analytics.desk.todaySessions")}
    >
      <PageState error={board.error} isPending={!board.data} onRetry={() => void board.refetch()}>
        {board.data ? (
          board.data.sessions.length ? (
            <ul className="divide-y divide-separator">
              {board.data.sessions.map((s) => (
                <li
                  key={s.eventId}
                  className="flex min-h-11 items-center justify-between gap-3 py-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{s.teamName}</span>
                    <span className="type-small block text-muted">
                      {formatTime(s.startsAt)} · {s.venue}
                    </span>
                  </span>
                  <span className="type-data shrink-0 text-muted">
                    {t("console.analytics.desk.arrivals", {
                      here: s.counts.here + s.counts.pickedUp,
                      expected: s.counts.expected,
                    })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              illustration="empty-schedule"
              title={t("console.analytics.overview.noSessions")}
              why={t("console.analytics.overview.noSessionsWhy")}
            />
          )
        ) : null}
      </PageState>
    </Panel>
  );
}
