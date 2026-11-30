import { AreaChart } from "@heroui-pro/react/area-chart";
import { useId } from "react";

/*
 * The KPI tile's sparkline (kpi.tsx), loaded on its own chunk. Pro's `KPI.Chart` lives in the same
 * module as the rest of the Pro KPI, so the compound `KPI` pulled recharts (about 115 KiB gzip) into
 * every route that shows a tile, with a sparkline or not: both Studio editors among them (budget
 * audit R5). This is the same chart from the Pro `AreaChart`, in the tile's chart slot: the markup,
 * classes, margins and gradient `KPI.Chart` draws, so every tile keeps its look.
 */
export interface KpiSparkProps {
  color: string;
  /** Oldest first; a null value is a gap, not a zero. */
  data: { value: number | null }[];
  height: number;
  strokeWidth: number;
}

export default function KpiSpark({ color, data, height, strokeWidth }: KpiSparkProps) {
  const gradient = `kpi-chart-gradient-${useId()}`;
  return (
    <div className="kpi__chart" data-slot="kpi-chart">
      <AreaChart data={data} height={height} margin={{ bottom: 0, left: 0, right: 0, top: 4 }}>
        <defs>
          <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.2} />
            <stop offset="100%" stopColor={color} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <AreaChart.Area
          dataKey="value"
          fill={`url(#${gradient})`}
          isAnimationActive={false}
          stroke={color}
          strokeWidth={strokeWidth}
          type="monotone"
        />
      </AreaChart>
    </div>
  );
}
