import { AreaChart } from "@heroui-pro/react/area-chart";
import { BarChart } from "@heroui-pro/react/bar-chart";
import { ComposedChart } from "@heroui-pro/react/composed-chart";
import { RadialChart } from "@heroui-pro/react/radial-chart";
import { useId, useState, type ReactNode } from "react";

import { useMetricFormat, type MetricKind } from "./format";

/*
 * Chart wrappers on HeroUI Pro charts, with the brand's data rules: fixed series colours in a
 * fixed order (never cycled), one axis, a recessive grid, values formatted by the i18n kit.
 *
 * RTL: time runs left → right in every language, so each chart lays out `dir="ltr"` — Arabic
 * readers get the same physical time axis as a printed chart. Labels inside are still Arabic.
 */

/** Series colours, fixed order. Chart-1 + chart-3 are the two-series pair (dark-mode safe). */
export const SERIES = ["var(--chart-1)", "var(--chart-3)", "var(--muted)"] as const;

export type ChartRow = Record<string, string | number | null>;

export interface Series {
  key: string;
  label: string;
  color?: string;
}

interface Common {
  data: readonly ChartRow[];
  /** The category / time key in each row. */
  x: string;
  series: readonly Series[];
  kind?: MetricKind;
  currency?: string;
  height?: number;
}

/** Charts draw in place (no grow-in) for people who ask for reduced motion. */
function useAnimate() {
  const [animate] = useState(
    () =>
      typeof window === "undefined" ||
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );
  return animate;
}

function useValueFormatter(kind: MetricKind, currency?: string) {
  const f = useMetricFormat();
  return {
    tick: (v: number) => f.axis(v, kind, currency),
    value: (v: number | string) => f.value(Number(v), kind, currency),
  };
}

/** The physical-LTR frame every cartesian chart sits in. */
function Ltr({ children }: { children: ReactNode }) {
  // rtl-physical: the time axis reads left → right in Arabic too (see the header).
  return (
    <div className="min-w-0" dir="ltr">
      {children}
    </div>
  );
}

/** A rate or amount over time — a filled area (one series) or lines (two or three). */
export function TrendChart({ data, x, series, kind = "count", currency, height = 220 }: Common) {
  const animate = useAnimate();
  const fmt = useValueFormatter(kind, currency);
  const gid = useId().replace(/:/g, "");
  return (
    <Ltr>
      <AreaChart data={data as ChartRow[] as never} height={height}>
        <defs>
          {series.map((s, i) => (
            <linearGradient key={s.key} id={`${gid}-${i}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={s.color ?? SERIES[i]} stopOpacity={0.22} />
              <stop offset="100%" stopColor={s.color ?? SERIES[i]} stopOpacity={0.02} />
            </linearGradient>
          ))}
        </defs>
        <AreaChart.Grid vertical={false} />
        <AreaChart.XAxis dataKey={x} minTickGap={16} tickMargin={8} />
        <AreaChart.YAxis
          domain={kind === "percent" ? [0, 1] : undefined}
          tickFormatter={fmt.tick}
          width={kind === "money" ? 56 : 44}
        />
        {series.map((s, i) => (
          <AreaChart.Area
            isAnimationActive={animate}
            key={s.key}
            connectNulls
            dataKey={s.key}
            dot={false}
            fill={i === 0 ? `url(#${gid}-${i})` : "transparent"}
            name={s.label}
            stroke={s.color ?? SERIES[i]}
            strokeWidth={2}
            type="monotone"
          />
        ))}
        <AreaChart.Tooltip content={<AreaChart.TooltipContent valueFormatter={fmt.value} />} />
      </AreaChart>
    </Ltr>
  );
}

/** Magnitudes per category or month — grouped bars; `horizontal` for ranked categories. */
export function BarsChart({
  data,
  x,
  series,
  kind = "count",
  currency,
  height = 220,
  horizontal,
}: Common & { horizontal?: boolean }) {
  const animate = useAnimate();
  const fmt = useValueFormatter(kind, currency);
  return (
    <Ltr>
      <BarChart
        data={data as never}
        height={height}
        layout={horizontal ? "vertical" : "horizontal"}
      >
        <BarChart.Grid horizontal={!horizontal} vertical={!!horizontal} />
        {horizontal ? (
          <>
            <BarChart.XAxis tickFormatter={fmt.tick} type="number" />
            <BarChart.YAxis dataKey={x} type="category" width={112} />
          </>
        ) : (
          <>
            <BarChart.XAxis dataKey={x} tickMargin={8} />
            <BarChart.YAxis tickFormatter={fmt.tick} width={kind === "money" ? 56 : 44} />
          </>
        )}
        {series.map((s, i) => (
          <BarChart.Bar
            isAnimationActive={animate}
            key={s.key}
            dataKey={s.key}
            fill={s.color ?? SERIES[i]}
            maxBarSize={28}
            name={s.label}
            radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
          />
        ))}
        <BarChart.Tooltip
          content={<BarChart.TooltipContent valueFormatter={fmt.value} />}
          cursor={{ fill: "var(--surface-secondary)" }}
        />
      </BarChart>
    </Ltr>
  );
}

/** Due vs collected: bars for what was billed, a line for what came in. */
export function BilledCollectedChart({
  data,
  x,
  billed,
  collected,
  currency,
  height = 220,
}: {
  data: readonly ChartRow[];
  x: string;
  billed: Series;
  collected: Series;
  currency: string;
  height?: number;
}) {
  const animate = useAnimate();
  const fmt = useValueFormatter("money", currency);
  return (
    <Ltr>
      <ComposedChart data={data as never} height={height}>
        <ComposedChart.Grid vertical={false} />
        <ComposedChart.XAxis dataKey={x} tickMargin={8} />
        <ComposedChart.YAxis tickFormatter={fmt.tick} width={56} />
        <ComposedChart.Bar
          isAnimationActive={animate}
          dataKey={billed.key}
          fill={billed.color ?? SERIES[0]}
          maxBarSize={28}
          name={billed.label}
          radius={[4, 4, 0, 0]}
        />
        <ComposedChart.Line
          isAnimationActive={animate}
          dataKey={collected.key}
          dot={{ r: 3 }}
          name={collected.label}
          stroke={collected.color ?? SERIES[1]}
          strokeWidth={2}
          type="monotone"
        />
        <ComposedChart.Tooltip
          content={<ComposedChart.TooltipContent valueFormatter={fmt.value} />}
        />
      </ComposedChart>
    </Ltr>
  );
}

/** A single 0–1 rate as a ring, the value in the middle. */
export function RateRing({
  value,
  label,
  color = SERIES[0],
  height = 160,
}: {
  value: number | null;
  label: string;
  color?: string;
  height?: number;
}) {
  const animate = useAnimate();
  const f = useMetricFormat();
  const pct = value === null ? 0 : Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className="relative" style={{ height }}>
      <RadialChart
        barSize={14}
        data={[{ name: label, value: pct, fill: color }]}
        endAngle={-270}
        height={height}
        innerRadius="72%"
        outerRadius="100%"
        startAngle={90}
      >
        <RadialChart.AngleAxis angleAxisId={0} domain={[0, 100]} tick={false} type="number" />
        <RadialChart.Bar
          isAnimationActive={animate}
          angleAxisId={0}
          background={{ fill: "var(--surface-secondary)" }}
          cornerRadius={8}
          dataKey="value"
        />
      </RadialChart>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-semibold tabular-nums">{f.value(value, "percent")}</span>
        <span className="type-small text-muted">{label}</span>
      </div>
    </div>
  );
}
