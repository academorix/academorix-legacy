import { EmptyState } from "@/components/platform/empty-state";
import { useOnboardingAnalytics } from "@academorix/api/react";
import { JOURNEYS, type JourneyId, type StepFunnel } from "@academorix/domain";
import { roleCan } from "@academorix/iam";
import { useSearchParams } from "react-router";

import { SummaryTable } from "@/components/platform/summary-table";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n, useT } from "@/components/i18n/i18n";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { PageShell, ViewSwitcher } from "../layout";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { SearchAnalytics } from "./search-analytics-view";
import { SocialAnalytics } from "./social-analytics-view";

/*
 * /reports/onboarding (row 12.14): where the academy's members stop in each onboarding journey
 * — runs by status, then reached / completed / skipped / waiting per step. Counts only, never
 * who; owner / admin (`settings.tenant.edit`, re-checked by the server).
 */

export function OnboardingAnalyticsView() {
  const t = useT();
  const { me } = useConsoleSession();
  const allowed = roleCan(me?.consoleRole ?? null, "settings.tenant.edit");
  const [params, setParams] = useSearchParams();
  const raw = params.get("journey");
  const journey: JourneyId = JOURNEYS.find((j) => j === raw) ?? "personal";
  const rawTab = params.get("tab");
  const tab = rawTab === "search" || rawTab === "social" ? rawTab : "onboarding";
  // Search and Social are not onboarding: a neutral title there (review of R1-102).
  const title =
    tab === "onboarding" ? t("console.onb.analytics.title") : t("console.analytics.title");
  const description =
    tab === "onboarding"
      ? t("console.onb.analytics.description")
      : t("console.analytics.description");

  if (!allowed)
    return (
      <PageShell title={title} variant="list">
        <EmptyState
          title={t("console.onb.analytics.noAccess")}
          why={t("console.onb.analytics.askOwner")}
        />
      </PageShell>
    );

  return (
    <PageShell description={description} title={title} variant="list">
      <div className="space-y-6">
        <ViewSwitcher
          ariaLabel={t("console.analytics.tabs")}
          options={(["onboarding", "search", "social"] as const).map((id) => ({
            id,
            label: t(`console.analytics.tab.${id}`),
          }))}
          value={tab}
          onChange={(v) => {
            if (v === "onboarding") params.delete("tab");
            else params.set("tab", v);
            setParams(params, { replace: true });
          }}
        />
        {tab === "search" ? <SearchAnalytics /> : null}
        {tab === "social" ? <SocialAnalytics /> : null}
        {tab === "onboarding" ? (
          <>
            <ViewSwitcher
              ariaLabel={t("console.onb.analytics.journey")}
              options={JOURNEYS.map((j) => ({
                id: j,
                label: t(`console.onb.analytics.journeys.${j}`),
              }))}
              value={journey}
              onChange={(v) => {
                params.set("journey", v);
                setParams(params, { replace: true });
              }}
            />
            <Funnel journey={journey} />
          </>
        ) : null}
      </div>
    </PageShell>
  );
}

function Funnel({ journey }: { journey: JourneyId }) {
  const t = useT();
  const { format } = useI18n();
  const q = useOnboardingAnalytics(journey);
  const label = t("console.onb.analytics.kpis");
  const n = (v: number) => format.number(v);

  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data)
    return (
      <>
        <KpiStripSkeleton count={4} label={label} />
        <RowsSkeleton rows={5} />
      </>
    );
  const f = q.data;
  if (f.runs === 0)
    return (
      <EmptyState
        illustration="onboarding"
        title={t("console.onb.analytics.empty")}
        why={t("console.onb.analytics.emptyHint")}
      />
    );

  return (
    <>
      <KpiStrip label={label}>
        <MetricKpi label={t("console.onb.analytics.runs")} value={f.runs} />
        <MetricKpi
          kind="percent"
          label={t("console.onb.analytics.completionRate")}
          progress={f.completionRate / 100}
          value={f.completionRate / 100}
        />
        <MetricKpi
          detail={t("console.onb.analytics.deferred", { count: f.deferred })}
          label={t("console.onb.analytics.inProgress")}
          value={f.inProgress}
        />
        <MetricKpi label={t("console.onb.analytics.notStarted")} value={f.notStarted} />
      </KpiStrip>
      <Panel bodyClassName="px-0 pb-0" title={t("console.onb.analytics.steps")}>
        <SummaryTable<StepFunnel>
          caption={t("console.onb.analytics.steps")}
          columns={[
            {
              id: "step",
              header: t("console.onb.analytics.step"),
              cell: (s) => t.dynamic(`console.onb.step.${s.stepId}`, s.stepId),
            },
            ...(["reached", "completed", "skipped", "waiting"] as const).map((m) => ({
              id: m,
              header: t(`console.onb.analytics.measure.${m}`),
              align: "end" as const,
              cell: (s: StepFunnel) => n(s[m]),
            })),
          ]}
          getRowId={(s) => s.stepId}
          rows={f.steps}
        />
        {journey === "arrival" ? (
          <p className="type-small border-t border-separator px-4 py-3 text-muted">
            {t("console.onb.analytics.arrivalNote")}
          </p>
        ) : null}
      </Panel>
    </>
  );
}
