import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { useDevelopmentOverview } from "@academorix/api/react";
import { sport, type DashboardWidgetInstance, type SkillCategory } from "@academorix/domain";
import { useMemo } from "react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { KpiStrip, KpiStripSkeleton } from "../analytics/kpi-strip";
import { MetricKpi } from "../analytics/metric-kpi";
import { formatDate } from "../format";
import { FromTo } from "../from-to";
import { DashboardStudio, type DashboardWidget } from "../studio/dashboard-studio";
import { PageHeader, Panel } from "../ui";

/*
 * Development › Overview (plan §26–27, spec 051): direction and evidence, not "excellent in X".
 *   /development/overview   coverage KPIs · skills by category (group mean, previous → current,
 *                           how many athletes improve / hold / drop) · the latest assessments
 * Dashboard Studio, so staff reorder or hide the widgets. Data: GET /development/overview.
 */

const DEFAULT_LAYOUT: readonly DashboardWidgetInstance[] = [
  { id: "development.kpis", span: 3 },
  { id: "development.skills", span: 2 },
  { id: "development.recent", span: 1 },
];

export function DevelopmentOverviewView() {
  const t = useT();
  const widgets = useMemo<DashboardWidget[]>(
    () => [
      {
        id: "development.kpis",
        label: t("console.development.overview.kpis"),
        render: () => <Kpis />,
      },
      {
        id: "development.skills",
        label: t("console.development.overview.skills"),
        render: () => <Skills />,
      },
      {
        id: "development.recent",
        label: t("console.development.overview.recent"),
        render: () => <Recent />,
      },
    ],
    [t],
  );
  return (
    <DashboardStudio
      dashboardId="development"
      defaults={DEFAULT_LAYOUT}
      header={(customize) => (
        <PageHeader
          actions={customize}
          description={t("console.development.overview.description")}
          title={t("nav.item.development-overview")}
        />
      )}
      widgets={widgets}
    />
  );
}

function Kpis() {
  const t = useT();
  const q = useDevelopmentOverview();
  return (
    <PageState
      error={q.error}
      isPending={!q.data}
      label={t("console.development.overview.kpis")}
      skeleton={<KpiStripSkeleton count={3} label={t("console.development.overview.kpis")} />}
      onRetry={() => void q.refetch()}
    >
      {q.data ? <KpisBody o={q.data} /> : null}
    </PageState>
  );
}

function KpisBody({ o }: { o: NonNullable<ReturnType<typeof useDevelopmentOverview>["data"]> }) {
  const t = useT();
  if (o.athletes === 0)
    return (
      <Panel title={t("console.development.overview.kpis")}>
        <EmptyState
          title={t("console.development.overview.noAthletes.title")}
          why={t("console.development.overview.noAthletes.why")}
        />
      </Panel>
    );
  return (
    <KpiStrip label={t("console.development.overview.kpis")}>
      <MetricKpi
        href="/development/progress"
        label={t("console.development.overview.athletes")}
        value={o.athletes}
      />
      <MetricKpi
        detail={t("console.development.overview.assessedRecently.detail")}
        display={`${o.assessedRecently} / ${o.athletes}`}
        href="/development/assessments"
        label={t("console.development.overview.assessedRecently")}
        progress={o.assessedRecently / o.athletes}
        tone={o.assessedRecently / o.athletes < 0.5 ? "warning" : undefined}
        value={o.assessedRecently}
      />
      <MetricKpi
        href="/development/assessments"
        label={t("console.development.overview.last30")}
        value={o.assessmentsLast30Days}
      />
    </KpiStrip>
  );
}

function Skills() {
  const t = useT();
  const q = useDevelopmentOverview();
  const title = t("console.development.overview.skills");
  return (
    <Panel description={t("console.development.overview.skills.description")} title={title}>
      <PageState error={q.error} isPending={!q.data} label={title} onRetry={() => void q.refetch()}>
        {q.data ? (
          q.data.categories.every((c) => c.rated === 0) ? (
            <EmptyState
              title={t("console.development.overview.noRatings")}
              why={t("console.development.overview.noRatingsWhy")}
            />
          ) : (
            <ul className="divide-y divide-border">
              {q.data.categories.map((c) => (
                <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2" key={c.category}>
                  <span className="w-24 font-semibold">
                    {t(`console.development.skills.category.${c.category satisfies SkillCategory}`)}
                  </span>
                  <span className="w-28 tabular-nums">
                    {c.current === null ? (
                      <span className="text-muted">{t("console.development.skills.notRated")}</span>
                    ) : c.previous === null ? (
                      c.current
                    ) : (
                      <FromTo
                        from={c.previous}
                        label={t("console.development.skills.to")}
                        to={<span className="font-semibold">{c.current}</span>}
                      />
                    )}
                  </span>
                  <span className="type-small text-muted">
                    {t("console.development.overview.movement", {
                      rated: c.rated,
                      improving: c.improving,
                      steady: c.steady,
                      declining: c.declining,
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </PageState>
    </Panel>
  );
}

function Recent() {
  const t = useT();
  const q = useDevelopmentOverview();
  const title = t("console.development.overview.recent");
  return (
    <Panel
      action={
        <Link
          className="type-small text-link underline-offset-4 hover:underline"
          to="/development/assessments"
        >
          {t("console.development.overview.allAssessments")}
        </Link>
      }
      title={title}
    >
      <PageState error={q.error} isPending={!q.data} label={title} onRetry={() => void q.refetch()}>
        {q.data ? (
          q.data.recent.length === 0 ? (
            <EmptyState
              title={t("console.development.skills.noAssessments")}
              why={t("console.development.skills.noAssessmentsWhy")}
            />
          ) : (
            <ul className="divide-y divide-border">
              {q.data.recent.map((r) => (
                <li className="py-2" key={r.id}>
                  <Link
                    className="font-semibold underline-offset-4 hover:underline"
                    to={`/development/assessments/${r.athleteId}`}
                  >
                    {r.athleteName}
                  </Link>
                  <p className="type-small text-muted">
                    {`${formatDate(r.assessedAt.slice(0, 10))} · ${sport(r.sportKey).name} · `}
                    {t("console.development.skills.assessedBy", { name: r.assessedByName })}
                  </p>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </PageState>
    </Panel>
  );
}
