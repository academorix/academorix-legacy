import { BarChart } from "@heroui-pro/react/bar-chart";
import { prefersReducedMotion } from "@academorix/logic/react";
import { useState } from "react";

/*
 * Ranked counts as horizontal bars, on the HeroUI Pro bar chart with the brand's first series
 * colour. The numbers are always printed beside it (the dashboard lists them), so the chart is an
 * aid, not the only carrier. Time is not on an axis here, so no RTL flip is needed beyond the
 * physical frame the library draws in.
 */
export function SegmentChart({
  rows,
  seriesLabel,
  format,
  height = 220,
}: {
  rows: readonly { name: string; value: number }[];
  seriesLabel: string;
  format: (n: number) => string;
  height?: number;
}) {
  // Draw in place for people who ask for reduced motion.
  const [animate] = useState(() => !prefersReducedMotion());
  return (
    // rtl-physical: the bars are drawn left to right in every language, like a printed chart
    <div className="min-w-0" dir="ltr">
      <BarChart data={rows as never} height={height} layout="vertical">
        <BarChart.Grid horizontal={false} vertical />
        <BarChart.XAxis allowDecimals={false} type="number" />
        <BarChart.YAxis dataKey="name" type="category" width={104} />
        <BarChart.Bar
          dataKey="value"
          fill="var(--chart-1)"
          isAnimationActive={animate}
          maxBarSize={22}
          name={seriesLabel}
          radius={[0, 4, 4, 0]}
        />
        <BarChart.Tooltip
          content={
            <BarChart.TooltipContent valueFormatter={(v: number | string) => format(Number(v))} />
          }
          cursor={{ fill: "var(--surface-secondary)" }}
        />
      </BarChart>
    </div>
  );
}
