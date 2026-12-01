import type { OwnerSnapshot } from "@academorix/api";
import { useOwnerSnapshot } from "@academorix/api/react";

import { useI18n, useT } from "@/components/i18n/i18n";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { formatDate } from "../format";
import { ErrorNote } from "../ui";

/*
 * The academy at a glance (spec 051 §56): attendance, collections, arrears and capacity from the
 * reports snapshot. The money tiles appear only when the server returns them (`reports.finance`).
 */

export function ReportsOverview() {
  const t = useT();
  const q = useOwnerSnapshot();
  const label = t("console.ops.reports.home.overviewKpis");
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <KpiStripSkeleton count={4} label={label} />;
  return <OverviewTiles label={label} s={q.data} />;
}

function OverviewTiles({ s, label }: { s: OwnerSnapshot; label: string }) {
  const t = useT();
  const { format } = useI18n();
  const a = s.attendance;
  return (
    <div className="space-y-2">
      <KpiStrip label={label}>
        <MetricKpi
          comparison={t("console.analytics.vsPrev30d")}
          detail={t("console.ops.reports.home.overviewAtRisk", { count: a.atRisk })}
          href={a.href}
          kind="percent"
          label={t("console.analytics.kpi.attendance30d")}
          // delta is in percentage points against the 30 days before
          previous={a.rate30d === null || a.delta === null ? null : a.rate30d - a.delta / 100}
          tone={a.atRisk ? "warning" : undefined}
          value={a.rate30d}
        />
        {s.collections ? (
          <MetricKpi
            currency={s.collections.collectedThisMonth.currency}
            detail={t("console.ops.reports.home.overviewInvoiced", {
              amount: format.money(s.collections.invoicedThisMonth),
            })}
            href={s.collections.href}
            kind="money"
            label={t("console.analytics.kpi.collectedThisMonth")}
            value={s.collections.collectedThisMonth.amountMinor}
          />
        ) : null}
        {s.arrears ? (
          <MetricKpi
            currency={s.arrears.total.currency}
            detail={t("console.ops.reports.home.overviewOverdue", {
              payers: s.arrears.payers,
              amount: format.money(s.arrears.over60),
            })}
            href={s.arrears.href}
            kind="money"
            label={t("console.analytics.kpi.overdue")}
            tone={s.arrears.over60.amountMinor > 0 ? "danger" : undefined}
            value={s.arrears.total.amountMinor}
          />
        ) : null}
        <MetricKpi
          detail={
            s.capacity.rosterFill === null
              ? t("console.ops.reports.home.overviewFillNone", { full: s.capacity.fullSquads })
              : t("console.ops.reports.home.overviewFill", {
                  fill: format.percent(s.capacity.rosterFill),
                  full: s.capacity.fullSquads,
                })
          }
          href={s.capacity.href}
          kind="percent"
          label={t("console.ops.reports.home.overviewOccupancy")}
          value={s.capacity.occupancy}
        />
      </KpiStrip>
      <p className="type-small text-muted">
        {t("console.ops.reports.home.overviewAsOf", { date: formatDate(s.asOf.slice(0, 10)) })}
      </p>
    </div>
  );
}
