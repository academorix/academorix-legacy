import { useMedicalRoster } from "@academorix/api/react";
import type { DashboardWidgetInstance } from "@academorix/domain";
import { useMemo } from "react";
import { Link } from "react-router";

import { useI18n } from "@/lib/i18n";

import { GetAppsCard } from "@/components/dashboard/apps/get-apps";
import { formatWeekday } from "../format";
import { DashboardStudio, type DashboardWidget } from "../studio/dashboard-studio";
import { ErrorNote, PageHeader, Panel } from "../ui";
import { KpiStrip, KpiStripSkeleton } from "./kpi-strip";
import { MetricKpi } from "./metric-kpi";

/*
 * Medical staff: squad health as four counts (status words only — no diagnosis), each opening
 * the medical page filtered to it. Shared by the medical home and the medical page's strip.
 */

export type MedicalFilter = "injured" | "cleared" | "expired" | "none";

export function MedicalKpis({
  counts,
  active,
  onFilter,
}: {
  counts: { injured: number; cleared: number; clearanceExpired: number; noClearance: number };
  active?: MedicalFilter | null;
  /** On the medical page: apply the filter. Elsewhere the tiles link to the page. */
  onFilter?: (f: MedicalFilter | null) => void;
}) {
  const { t } = useI18n();
  const tile = (id: MedicalFilter) =>
    onFilter
      ? { onPress: () => onFilter(active === id ? null : id), isActive: active === id }
      : { href: `/health/medical?show=${id}` };
  return (
    <KpiStrip label={t("console.analytics.medical.kpis")}>
      <MetricKpi
        label={t("console.analytics.medical.injured")}
        tone={counts.injured ? "danger" : undefined}
        value={counts.injured}
        {...tile("injured")}
      />
      <MetricKpi
        label={t("console.analytics.medical.cleared")}
        value={counts.cleared}
        {...tile("cleared")}
      />
      <MetricKpi
        label={t("console.analytics.medical.expired")}
        tone={counts.clearanceExpired ? "warning" : undefined}
        value={counts.clearanceExpired}
        {...tile("expired")}
      />
      <MetricKpi
        label={t("console.analytics.medical.none")}
        value={counts.noClearance}
        {...tile("none")}
      />
    </KpiStrip>
  );
}

const DEFAULT_LAYOUT: readonly DashboardWidgetInstance[] = [{ id: "medical.kpis", span: 3 }];

/** The medical home on Dashboard Studio (spec 051 §7). */
export function MedicalDashboard() {
  const { t } = useI18n();
  const widgets = useMemo<DashboardWidget[]>(
    () => [
      {
        id: "medical.kpis",
        label: t("console.analytics.medical.kpis"),
        render: () => <SquadHealth />,
      },
    ],
    [t],
  );
  return (
    <DashboardStudio
      dashboardId="medical"
      defaults={DEFAULT_LAYOUT}
      header={(customize) => (
        <PageHeader
          actions={
            <>
              <Link
                className="type-small text-link underline-offset-4 hover:underline"
                to="/health/medical"
              >
                {t("console.analytics.medical.open")}
              </Link>
              {customize}
            </>
          }
          description={formatWeekday(new Date())}
          title={t("console.analytics.medical.title")}
        />
      )}
      widgets={widgets}
    >
      <GetAppsCard />
    </DashboardStudio>
  );
}

function SquadHealth() {
  const { t } = useI18n();
  const q = useMedicalRoster();
  if (q.isError)
    return (
      <Panel title={t("console.analytics.medical.kpis")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </Panel>
    );
  return q.data ? (
    <MedicalKpis counts={q.data.counts} />
  ) : (
    <KpiStripSkeleton count={4} label={t("console.analytics.medical.kpis")} />
  );
}
