import { BarChart } from "@heroui-pro/react/bar-chart";

import { Ltr } from "@/components/case-kit";

/* The alert drawer's weekly history, a chunk of its own: the chart library stays out of the first load. */
export default function AlertHistoryChart({
  label,
  points,
}: {
  label: string;
  points: readonly { week: string; value: number }[];
}) {
  return (
    <Ltr>
      <BarChart aria-label={label} data={points.map((p) => ({ ...p }))} height={120}>
        <BarChart.XAxis dataKey="week" tickMargin={6} />
        <BarChart.Bar
          dataKey="value"
          fill="var(--mark)"
          isAnimationActive={false}
          maxBarSize={28}
          radius={[2, 2, 0, 0]}
        />
      </BarChart>
    </Ltr>
  );
}
