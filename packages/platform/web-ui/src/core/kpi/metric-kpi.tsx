import { Kpi, type KpiState, type KpiTrend } from "./kpi";
import type { ReactNode } from "react";

import { useT } from "../i18n";

import { useMetricFormat, type GoodWhen, type MetricKind } from "./format";

/*
 * One metric: formats a number (count, percent, money in minor units) and its change against
 * the previous period, then draws it through the platform `Kpi` (R1-40), which owns the tile,
 * the pressable modes and every data state. `value` undefined = loading, null = empty.
 */

export interface MetricKpiProps {
  label: string;
  /** Null renders "—" (nothing countable yet), undefined a skeleton. */
  value: number | null | undefined;
  kind?: MetricKind;
  /** Money: the ISO currency of `value` (minor units). */
  currency?: string;
  /**
   * Money: the currency code stands small beside the figure as its prefix ("AED" · "41,047",
   * the board's KpiGroup tile) instead of inside the formatted number. Needs `currency`.
   */
  currencyPrefix?: boolean;
  /** The figure is checked: a tick beside the label with these words (`Kpi verified`). */
  verified?: string;
  /** The same-length period before, for the change chip. */
  previous?: number | null;
  goodWhen?: GoodWhen;
  /** "vs previous 30 days" — defaults to the generic "vs previous period". */
  comparison?: string;
  /** Replaces the formatted value ("3 / 12"). */
  display?: ReactNode;
  /** A short line under the value. */
  detail?: ReactNode;
  tone?: "danger" | "warning" | "success";
  icon?: ReactNode;
  /** Sparkline points, oldest first; null = no data that period (a gap, not a zero). */
  spark?: readonly (number | null)[];
  /** 0–1: a progress bar under the value. */
  progress?: number | null;
  /**
   * Makes the progress bar an accessible meter (used / cap): its value and the words a screen
   * reader says ("120 of 500 requests (24%)"). Without it the bar is decoration (aria-hidden).
   */
  meter?: { value: number; max: number; valueText: string };
  /** Drill-down: the report or list behind the figure. */
  href?: string;
  /** Filter toggle (list pages); `isActive` marks the applied filter. */
  onPress?: () => void;
  isActive?: boolean;
  /** `lg`: the wall-screen figure (Focus Mode). */
  size?: "md" | "lg";
  /** Overrides the state drawn from `value` (undefined = loading, null = empty). */
  state?: KpiState;
  onRetry?: () => void;
  staleNote?: string;
  emptyNote?: string;
  className?: string;
}

export function MetricKpi({
  value,
  kind = "count",
  currency,
  currencyPrefix,
  previous,
  goodWhen = "up",
  comparison,
  display,
  state,
  ...rest
}: MetricKpiProps) {
  const t = useT();
  const f = useMetricFormat();
  const split = !!currencyPrefix && kind === "money" && !!currency && display === undefined;
  const formatted = f.value(value, kind, currency, { whole: true, bare: split });
  const delta =
    previous === undefined ? null : f.delta({ value: value ?? null, previous }, kind, goodWhen);
  const trend: KpiTrend | null = delta
    ? { ...delta, comparison: comparison ?? t("console.analytics.vsPrevious") }
    : null;
  const resolved: KpiState =
    state ?? (value === undefined && display === undefined ? "loading" : "ready");
  return (
    <Kpi
      {...rest}
      prefix={split ? currency : undefined}
      state={resolved}
      trend={trend}
      value={display ?? (value === null || value === undefined ? null : formatted)}
      valueText={display === undefined || typeof display === "string" ? undefined : formatted}
    />
  );
}
