/*
 * The console's analytics kit — every figure, strip and chart in the console is built from
 * these (HeroUI Pro KPI / KPIGroup / TrendChip / Widget / charts). Charts pull recharts, so the
 * kit is imported by lazy route components only, never by the shell.
 */
export { ChartCard, type ChartCardProps, type LegendItem } from "./chart-card";
export {
  BarsChart,
  BilledCollectedChart,
  RateRing,
  SERIES,
  TrendChart,
  type ChartRow,
  type Series,
} from "./charts";
export { filterToggle } from "./filter-toggle";
export { useMetricFormat, type GoodWhen, type MetricDelta, type MetricKind } from "./format";
export { KpiStrip, KpiStripSkeleton } from "./kpi-strip";
export { MetricKpi, type MetricKpiProps } from "./metric-kpi";
export { moneySum } from "./money-sum";
export { useAnalyticsScope } from "./scope";
