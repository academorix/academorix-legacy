import { useMemo } from "react";

import { KpiStrip, KpiStripSkeleton } from "@/components/dashboard/analytics/kpi-strip";
import { MetricKpi, type MetricKpiProps } from "@/components/dashboard/analytics/metric-kpi";

/** One figure of a list page's KPI group, computed from the page's rows. */
export interface KpiSpec<T> {
  id: string;
  label: string;
  /** The figure: a count (`rows.filter(…).length`), a sum, a share. */
  value: (rows: readonly T[]) => number;
  kind?: MetricKpiProps["kind"];
  /** Money: the ISO currency of a minor-unit `value`. */
  currency?: string | ((rows: readonly T[]) => string | undefined);
  /** Colours the figure when it is above zero (overdue, failed, pending review…). */
  warn?: "warning" | "danger";
  detail?: (rows: readonly T[]) => string | undefined;
  /** Spread from `filterToggle(…)`: pressing the tile applies the list filter it counts. */
  toggle?: Pick<MetricKpiProps, "onPress" | "isActive">;
}

/**
 * The KPI group of a CRUD list (spec 056 §8): composable figures over the same rows the table
 * shows — total, active, pending, warnings, money — so the numbers and the list always agree.
 * Skeleton while the rows load; nothing while the load failed (the table carries the error).
 */
export function ResourceKpis<T>({
  label,
  rows,
  items,
}: {
  /** The group's accessible name, e.g. "Staff figures". */
  label: string;
  rows: readonly T[] | null;
  items: readonly KpiSpec<T>[];
}) {
  const values = useMemo(
    () => (rows ? items.map((k) => ({ k, n: k.value(rows), detail: k.detail?.(rows) })) : null),
    [rows, items],
  );
  if (!values) return <KpiStripSkeleton count={items.length} label={label} />;
  return (
    <KpiStrip label={label}>
      {values.map(({ k, n, detail }) => (
        <MetricKpi
          key={k.id}
          currency={typeof k.currency === "function" ? k.currency(rows ?? []) : k.currency}
          detail={detail}
          kind={k.kind}
          label={k.label}
          tone={k.warn && n > 0 ? k.warn : undefined}
          value={n}
          {...k.toggle}
        />
      ))}
    </KpiStrip>
  );
}
