import type { Money } from "@academorix/domain";
import { useMemo } from "react";

import { KpiStrip, KpiStripSkeleton } from "@/components/dashboard/analytics/kpi-strip";
import { moneySum } from "@/components/dashboard/analytics/money-sum";
import { MetricKpi, type MetricKpiProps } from "@/components/dashboard/analytics/metric-kpi";

/** One figure of a list page's KPI group, computed from the page's rows. */
export interface KpiSpec<T> {
  id: string;
  label: string;
  /** The figure: a count (`rows.filter(…).length`), a share. Not for money — use `money`. */
  value?: (rows: readonly T[]) => number;
  /**
   * Money: the amounts to total. One currency shows one figure; several show "AED 1,200 +
   * SAR 300" (never added across currencies).
   */
  money?: (rows: readonly T[]) => readonly Money[];
  kind?: MetricKpiProps["kind"];
  /** Money from a computed `value`: the ISO currency of that minor-unit figure. */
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
 * Built on the platform `KpiGroup` / `Kpi`: a skeleton (after 300 ms) while the rows load, a
 * failed tile with retry when `failed`.
 *
 * The figures are computed client-side from the rows the page holds, which is exact while a
 * list hook returns the whole list (every list that uses this today). Spec 056 §8 asks for
 * backend aggregates; once a list is cursor-paginated its KPIs must come from an aggregate
 * endpoint instead — see the decision note in the PR for this lane.
 */
export function ResourceKpis<T>({
  label,
  rows,
  items,
  failed,
  onRetry,
}: {
  /** The group's accessible name, e.g. "Staff figures". */
  label: string;
  rows: readonly T[] | null;
  items: readonly KpiSpec<T>[];
  /** The rows failed to load: every tile says so (the table carries the full error). */
  failed?: boolean;
  /** Retry for a failed load; each failed tile gets a button. */
  onRetry?: () => void;
}) {
  const values = useMemo(
    () =>
      rows
        ? items.map((k) => {
            const sum = k.money ? moneySum(k.money(rows)) : null;
            return {
              k,
              sum,
              n: sum ? (sum.value ?? 0) : (k.value?.(rows) ?? 0),
              detail: k.detail?.(rows),
            };
          })
        : null,
    [rows, items],
  );
  if (failed && !values) {
    return (
      <KpiStrip label={label}>
        {items.map((k) => (
          <MetricKpi key={k.id} label={k.label} state="failed" value={null} onRetry={onRetry} />
        ))}
      </KpiStrip>
    );
  }
  if (!values) return <KpiStripSkeleton count={items.length} label={label} />;
  return (
    <KpiStrip label={label}>
      {values.map(({ k, sum, n, detail }) => (
        <MetricKpi
          key={k.id}
          currency={
            sum
              ? sum.currency
              : typeof k.currency === "function"
                ? k.currency(rows ?? [])
                : k.currency
          }
          detail={detail}
          display={sum?.display}
          kind={sum ? sum.kind : k.kind}
          label={k.label}
          tone={k.warn && n > 0 ? k.warn : undefined}
          value={sum ? sum.value : n}
          {...k.toggle}
        />
      ))}
    </KpiStrip>
  );
}
