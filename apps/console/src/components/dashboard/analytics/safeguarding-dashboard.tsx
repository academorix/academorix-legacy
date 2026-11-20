import { PageState } from "@/components/platform/page-states";
import { useSafeguardingCases } from "@academorix/api/react";
import { SEVERITY_ORDER, type DashboardWidgetInstance } from "@academorix/domain";
import { useEffect, useMemo } from "react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { MONO } from "@/components/platform/figure";
import { AttentionChip } from "@/components/platform/status";
import { useI18n } from "@/lib/i18n";

import { useAssistantContext } from "../assistant";
import { formatWeekday } from "../format";
import { DashboardStudio, type DashboardWidget } from "../studio/dashboard-studio";
import { ErrorNote, PageHeader, Panel } from "../ui";
import { KpiStrip, KpiStripSkeleton } from "./kpi-strip";
import { MetricKpi } from "./metric-kpi";

/*
 * Home for the designated safeguarding lead (R1-31): the open queue as three counts, then the
 * cases in order of severity and triage time. Reference, category, severity and status only:
 * never a child's name or a summary on a dashboard. Every row opens the case page.
 */

const link = "type-small text-link underline-offset-4 hover:underline";
const PAGE = "/health/safeguarding";
// A queue left open on a desk must not read "No open cases" for long: the home asks again.
const REFRESH_MS = 60_000;

function useLiveCases() {
  const q = useSafeguardingCases();
  const { refetch } = q;
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void refetch();
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refetch]);
  return q;
}

const DEFAULT_LAYOUT: readonly DashboardWidgetInstance[] = [
  { id: "safeguarding.kpis", span: 3 },
  { id: "safeguarding.queue", span: 3 },
];

export function SafeguardingDashboard() {
  const { t } = useI18n();
  // Safeguarding records never reach the assistant: the page registers a plain dashboard context.
  useAssistantContext({
    kind: "dashboard",
    recordId: null,
    label: t("console.home.safeguarding.title"),
  });
  const widgets = useMemo<DashboardWidget[]>(
    () => [
      {
        id: "safeguarding.kpis",
        label: t("console.home.safeguarding.kpis"),
        permission: "safeguarding.cases.read",
        render: () => <CaseKpis />,
      },
      {
        id: "safeguarding.queue",
        label: t("console.home.safeguarding.queue"),
        permission: "safeguarding.cases.read",
        render: () => <CaseQueue />,
      },
    ],
    [t],
  );
  return (
    <DashboardStudio
      dashboardId="safeguarding"
      defaults={DEFAULT_LAYOUT}
      header={(customize) => (
        <PageHeader
          actions={
            <>
              <Link className={link} to={PAGE}>
                {t("console.home.safeguarding.openLink")}
              </Link>
              {customize}
            </>
          }
          description={formatWeekday(new Date())}
          title={t("console.home.safeguarding.title")}
        />
      )}
      widgets={widgets}
    />
  );
}

function CaseKpis() {
  const { t } = useI18n();
  const q = useLiveCases();
  const label = t("console.home.safeguarding.kpis");
  if (q.isError)
    return (
      <Panel title={label}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  if (!q.data) return <KpiStripSkeleton count={3} label={label} />;
  const open = q.data.queue;
  const overdue = open.filter((c) => c.overdue).length;
  const urgent = open.filter((c) => SEVERITY_ORDER[c.severity] <= SEVERITY_ORDER.high).length;
  return (
    <KpiStrip label={label}>
      <MetricKpi href={PAGE} label={t("console.home.safeguarding.openCases")} value={open.length} />
      <MetricKpi
        href={PAGE}
        label={t("console.home.safeguarding.overdue")}
        tone={overdue ? "warning" : undefined}
        value={overdue}
      />
      <MetricKpi
        href={PAGE}
        label={t("console.home.safeguarding.urgent")}
        tone={urgent ? "danger" : undefined}
        value={urgent}
      />
    </KpiStrip>
  );
}

function CaseQueue() {
  const { t } = useI18n();
  const q = useLiveCases();
  const rows = useMemo(
    () =>
      [...(q.data?.queue ?? [])]
        .sort(
          (a, b) =>
            SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
            a.triageDueAt.localeCompare(b.triageDueAt),
        )
        .slice(0, 6),
    [q.data],
  );
  return (
    <Panel
      action={
        <Link className={link} to={PAGE}>
          {t("console.home.safeguarding.openLink")}
        </Link>
      }
      bodyClassName="pb-2"
      title={t("console.home.safeguarding.queue")}
    >
      <PageState error={q.error} isPending={!q.data} onRetry={() => void q.refetch()}>
        {rows.length ? (
          <ul className="divide-y divide-separator">
            {rows.map((c) => (
              <li key={c.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <Link
                    className={`block truncate font-medium underline-offset-4 hover:underline ${MONO}`}
                    to={PAGE}
                  >
                    {c.reference}
                  </Link>
                  <span className="type-small block truncate text-muted">
                    {t.dynamic(`console.care.safety.kit.concernCategory.${c.category}`, c.category)}
                    {" · "}
                    {t.dynamic(`console.care.safety.kit.severity.${c.severity}`, c.severity)}
                    {" · "}
                    {t.dynamic(`console.care.safety.kit.caseStatus.${c.status}`, c.status)}
                  </span>
                </span>
                {c.overdue ? (
                  <AttentionChip
                    label={t("console.home.safeguarding.triageOverdue")}
                    status="action_required"
                  />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            className="py-6"
            title={t("console.home.safeguarding.none")}
            why={t("console.home.safeguarding.noneWhy")}
          />
        )}
      </PageState>
    </Panel>
  );
}
