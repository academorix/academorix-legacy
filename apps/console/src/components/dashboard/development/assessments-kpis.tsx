import { PageState } from "@/components/platform/page-states";
import { useDevelopmentOverview } from "@academorix/api/react";

import { useT } from "@/components/i18n/i18n";

import { KpiStrip, KpiStripSkeleton } from "../analytics/kpi-strip";
import { MetricKpi } from "../analytics/metric-kpi";

/**
 * Assessments page → coverage at a glance: athletes in reach, how many were assessed in the last
 * 90 days, assessments in the last 30. The same figures the Development overview reads
 * (`useDevelopmentOverview`); nothing is worked out here beyond the share. With no athletes the
 * strip stays out of the way (the table below says so).
 */
export function AssessmentKpis() {
  const t = useT();
  const q = useDevelopmentOverview();
  const label = t("console.development.overview.kpis");
  const o = q.data;
  return (
    <PageState
      error={q.error}
      isPending={!o}
      label={label}
      skeleton={<KpiStripSkeleton count={3} label={label} />}
      onRetry={() => void q.refetch()}
    >
      {o && o.athletes > 0 ? (
        <KpiStrip label={label}>
          <MetricKpi label={t("console.development.overview.athletes")} value={o.athletes} />
          <MetricKpi
            detail={t("console.development.overview.assessedRecently.detail")}
            display={`${o.assessedRecently} / ${o.athletes}`}
            label={t("console.development.overview.assessedRecently")}
            progress={o.assessedRecently / o.athletes}
            value={o.assessedRecently}
          />
          <MetricKpi
            label={t("console.development.overview.last30")}
            value={o.assessmentsLast30Days}
          />
        </KpiStrip>
      ) : null}
    </PageState>
  );
}
