/**
 * Academorix file contract:
 * Purpose: `BarChart`, the columns of the chart card (ACA-2727, ACA-2863): one series over a category axis on Recharts,
 *          the latest column in the academy's accent and the rest in its soft tone, with the same numbers as a data
 *          table only assistive technology reads.
 * Boundary: presentation only; the card passes the locale, the direction and every word. Rebuilt from Stackra's web
 *           `BarChart` under ADR 0052 (copy, don't depend), cut to one series and the parts the card draws; see
 *           NOTICE in this folder.
 * Runtime: browser (a card's sandboxed frame)
 * Governing contract: ADR 0052 decisions 2 and 3; WCAG 2.2 SC 1.1.1 and 1.4.11; ADR 0060 (right-to-left).
 */
import { useId, type ReactElement } from "react";
import {
  Bar,
  BarChart as RechartsBarChart,
  CartesianGrid,
  Cell,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

/** The corner radius of a column's free end. */
const RADIUS = 4;

/** The text of an axis tick: the muted colour at the theme's smallest step. */
const TICK = { fill: "var(--muted)", fontSize: 10 } as const;

/** One column of the chart. */
export interface BarDatum {
  /** The category the column stands for. */
  label: string;
  /** The column's value. */
  value: number;
}

/** Props of {@link BarChart}. */
export interface BarChartProps {
  /** The chart's name: the plot's accessible name and the data table's caption. */
  label: string;
  /** The columns, in the order they are drawn. */
  data: readonly BarDatum[];
  /** The series' name, for the tooltip and the data table. */
  seriesLabel: string;
  /** How a value is written (ticks, tooltip and data table), in the reader's language. */
  formatValue: (value: number) => string;
  /** The reader's direction: columns run from the right in Arabic. */
  isRtl: boolean;
  /** The plot's height in pixels; 200 when left out. */
  height?: number;
}

/**
 * Columns over a category axis. The latest column is the accent, the rest its soft tone with a one-pixel edge (3:1 on
 * the card, so the edge holds WCAG 1.4.11); the pointed column takes the colour while the others stand back.
 *
 * @param props - the columns, their words and the reader's direction
 * @returns the chart
 */
export function BarChart({
  label,
  data,
  seriesLabel,
  formatValue,
  isRtl,
  height = 200,
}: BarChartProps): ReactElement {
  const id = useId().replaceAll(/[^\w-]/g, "");
  const rows = data.map((row) => ({ label: row.label, value: row.value }));
  const latest = rows.length - 1;
  const side = isRtl ? ("right" as const) : ("left" as const);
  return (
    <figure data-slot="chart" className="m-0 flex w-full min-w-0 flex-col gap-3">
      <RechartsBarChart
        data={rows}
        layout="horizontal"
        responsive
        style={{ width: "100%", height }}
        margin={{ top: 8, left: 12, right: 12 }}
        barGap={4}
        role="img"
        aria-label={label}
      >
        <defs>
          <linearGradient id={`${id}-on`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="color-mix(in oklab, var(--chart-accent), white 16%)" />
            <stop offset="100%" stopColor="var(--chart-accent)" />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--muted)" strokeOpacity={0.15} vertical={false} />
        <XAxis
          dataKey="label"
          type="category"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tick={TICK}
          reversed={isRtl}
        />
        <YAxis
          type="number"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          tick={isRtl ? { ...TICK, textAnchor: "end" as const } : TICK}
          tickFormatter={(figure: unknown) =>
            typeof figure === "number" ? formatValue(figure) : String(figure)
          }
          orientation={side}
          width="auto"
        />
        <Tooltip
          cursor={{ fill: "currentColor", fillOpacity: 0.05 }}
          formatter={(figure: unknown) =>
            typeof figure === "number" ? formatValue(figure) : String(figure)
          }
          labelStyle={{ color: "var(--foreground)" }}
          contentStyle={{
            background: "var(--overlay)",
            color: "var(--overlay-foreground)",
            border: "1px solid var(--separator)",
            borderRadius: "var(--radius-control)",
            fontSize: 12,
          }}
        />
        <Bar dataKey="value" name={seriesLabel} radius={RADIUS} maxBarSize={48}>
          {rows.map((row, index) =>
            index === latest ? (
              <Cell key={row.label} fill={`url(#${id}-on)`} />
            ) : (
              <Cell
                key={row.label}
                fill="color-mix(in oklab, var(--chart-accent) 35%, var(--surface))"
                stroke="var(--field-border)"
                strokeWidth={1}
              />
            ),
          )}
        </Bar>
      </RechartsBarChart>
      <table className="sr-only" data-slot="chart-table">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">{label}</th>
            <th scope="col">{seriesLabel}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{formatValue(row.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
