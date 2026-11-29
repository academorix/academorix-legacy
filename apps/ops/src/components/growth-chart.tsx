import { BarChart } from "@heroui-pro/react/bar-chart";
import { prefersReducedMotion } from "@academorix/logic/react";
import { useState } from "react";

/*
 * Counts per month as grouped columns, on the HeroUI Pro bar chart with the brand's first two
 * series colours. The figures are printed in a table beside it (the dashboard lists them), so the
 * chart is an aid, not the only carrier. Time runs left to right in every language, like a
 * printed chart, so the frame is physical.
 */
export function GrowthChart({
  rows,
  firstLabel,
  secondLabel,
  format,
  height = 220,
}: {
  rows: readonly { label: string; first: number; second: number }[];
  firstLabel: string;
  secondLabel: string;
  format: (n: number) => string;
  height?: number;
}) {
  // Draw in place for people who ask for reduced motion.
  const [animate] = useState(() => !prefersReducedMotion());
  return (
    // rtl-physical: months are drawn left to right in every language
    <div className="min-w-0" dir="ltr">
      <BarChart data={rows as never} height={height}>
        <BarChart.Grid horizontal vertical={false} />
        <BarChart.XAxis dataKey="label" />
        <BarChart.YAxis allowDecimals={false} width={32} />
        <BarChart.Bar
          dataKey="first"
          fill="var(--chart-1)"
          isAnimationActive={animate}
          maxBarSize={18}
          name={firstLabel}
          radius={[4, 4, 0, 0]}
        />
        <BarChart.Bar
          dataKey="second"
          fill="var(--chart-2)"
          isAnimationActive={animate}
          maxBarSize={18}
          name={secondLabel}
          radius={[4, 4, 0, 0]}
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
