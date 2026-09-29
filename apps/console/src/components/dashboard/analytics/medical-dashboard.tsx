import { useMedicalRoster } from "@academorix/api/react";
import { Link } from "react-router";

import { useI18n } from "@/lib/i18n";

import { formatWeekday } from "../format";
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

export function MedicalDashboard() {
  const { t } = useI18n();
  const q = useMedicalRoster();
  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <Link
            className="type-small text-link underline-offset-4 hover:underline"
            to="/health/medical"
          >
            {t("console.analytics.medical.open")}
          </Link>
        }
        description={formatWeekday(new Date())}
        title={t("console.analytics.medical.title")}
      />
      {q.isError ? (
        <Panel title={t("console.analytics.medical.kpis")}>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Panel>
      ) : q.data ? (
        <MedicalKpis counts={q.data.counts} />
      ) : (
        <KpiStripSkeleton count={4} label={t("console.analytics.medical.kpis")} />
      )}
    </div>
  );
}
