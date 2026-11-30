import { KpiStrip, KpiStripSkeleton } from "@/components/dashboard/analytics/kpi-strip";
import { MetricKpi, type MetricKpiProps } from "@/components/dashboard/analytics/metric-kpi";

/** One tile of a list page's KPI group, with the id its key comes from. */
export type ResourceKpiTile = MetricKpiProps & { id: string };

/**
 * The drawing half of `ResourceKpis`. HeroUI Pro's KPI primitive pulls the chart kit (recharts, about
 * 115 KiB gzip), and `ResourceKpis` sits in the shared platform chunk every screen loads, so it is
 * loaded on demand (`React.lazy` in resource-kpis.tsx), as the page skeleton's tiles are in ui.tsx.
 */
export default function ResourceKpiStrip({
  label,
  count,
  tiles,
}: {
  label: string;
  /** How many skeleton tiles to show while `tiles` is null (the rows are loading). */
  count: number;
  tiles: readonly ResourceKpiTile[] | null;
}) {
  if (!tiles) return <KpiStripSkeleton count={count} label={label} />;
  return (
    <KpiStrip label={label}>
      {tiles.map(({ id, ...tile }) => (
        <MetricKpi key={id} {...tile} />
      ))}
    </KpiStrip>
  );
}
