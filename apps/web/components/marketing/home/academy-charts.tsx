"use client";

import { cn } from "@heroui/styles";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Badge } from "../badge";

/**
 * Demo data in the shape of the fixture adapter's academy: deterministic so SSR and the
 * client agree. Attendance is % of expected athletes per day; money is AED thousands.
 */
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const WEEKS = 12;

function seeded(i: number) {
  const x = Math.sin(i * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

const HEAT: number[][] = DAYS.map((_, d) =>
  Array.from({ length: WEEKS }, (_, w) => {
    if (d === 4) return 0; // Friday: no sessions
    const base = d === 5 ? 90 : d === 6 ? 70 : 80;
    return Math.round(Math.min(99, base - 8 + seeded(d * 31 + w) * 18 + w * 0.4));
  }),
);

const MONTHS = [
  { m: "Jan", collected: 96, overdue: 11.2 },
  { m: "Feb", collected: 101, overdue: 10.4 },
  { m: "Mar", collected: 99, overdue: 9.1 },
  { m: "Apr", collected: 104, overdue: 8.7 },
  { m: "May", collected: 108, overdue: 7.2 },
  { m: "Jun", collected: 95, overdue: 6.9 },
  { m: "Jul", collected: 88, overdue: 6.1 },
  { m: "Aug", collected: 112, overdue: 5.4 },
  { m: "Sep", collected: 118, overdue: 4.9 },
];

/** Five-step sequential ramp on the mark colour; "no sessions" is its own hatched cell. */
function heatClass(v: number) {
  if (v === 0)
    return "bg-[repeating-linear-gradient(45deg,var(--separator)_0_2px,transparent_2px_6px)]";
  if (v < 70) return "bg-mark/20";
  if (v < 78) return "bg-mark/40";
  if (v < 85) return "bg-mark/60";
  if (v < 92) return "bg-mark/80";
  return "bg-mark";
}

function Heatmap() {
  const avg = Math.round(
    HEAT.flat()
      .filter((v) => v > 0)
      .reduce((s, v) => s + v, 0) / HEAT.flat().filter((v) => v > 0).length,
  );
  return (
    <figure className="flex flex-col gap-4 rounded-[6px] bg-surface p-5 shadow-(--surface-shadow)">
      <figcaption className="flex items-start justify-between gap-3">
        <span>
          <span className="block font-semibold">Attendance by day</span>
          <span className="text-sm text-muted">Last 12 weeks · % of expected athletes</span>
        </span>
        <Badge tone="example">Demo data</Badge>
      </figcaption>
      <div
        aria-label={`Heatmap: average attendance ${avg}% across 12 weeks; Saturdays highest, no sessions on Fridays.`}
        className="grid grid-cols-[32px_1fr] gap-2"
        role="img"
      >
        <div aria-hidden className="grid grid-rows-7 gap-1 text-[11px] text-muted">
          {DAYS.map((d) => (
            <span key={d} className="flex items-center">
              {d}
            </span>
          ))}
        </div>
        <div aria-hidden className="grid grid-rows-7 gap-1">
          {HEAT.map((row, d) => (
            <div key={d} className="grid grid-cols-12 gap-1">
              {row.map((v, w) => (
                <span
                  key={w}
                  className={cn("aspect-square rounded-[2px]", heatClass(v))}
                  title={v ? `${DAYS[d]} week ${w + 1}: ${v}%` : `${DAYS[d]}: no sessions`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div aria-hidden className="flex items-center gap-2 text-[11px] text-muted">
        <span>Lower</span>
        {[20, 40, 60, 80, 100].map((o) => (
          <span key={o} className="size-3 rounded-[2px] bg-mark" style={{ opacity: o / 100 }} />
        ))}
        <span>Higher</span>
        <span className="ms-3 size-3 rounded-[2px] bg-[repeating-linear-gradient(45deg,var(--separator)_0_2px,transparent_2px_6px)]" />
        <span>No sessions</span>
      </div>
    </figure>
  );
}

function Revenue() {
  return (
    <figure className="flex flex-col gap-4 rounded-[6px] bg-surface p-5 shadow-(--surface-shadow)">
      <figcaption className="flex items-start justify-between gap-3">
        <span>
          <span className="block font-semibold">Collected vs overdue</span>
          <span className="text-sm text-muted">AED thousands per month</span>
        </span>
        <Badge tone="example">Demo data</Badge>
      </figcaption>
      <div
        aria-label="Chart: collections grew from AED 96k in January to AED 118k in September while overdue fell from AED 11.2k to AED 4.9k."
        className="h-[240px] w-full"
        role="img"
      >
        <ResponsiveContainer height="100%" width="100%">
          <ComposedChart data={MONTHS} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
            <CartesianGrid stroke="var(--separator)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              axisLine={false}
              dataKey="m"
              tick={{ fill: "var(--muted)", fontSize: 11 }}
              tickLine={false}
            />
            <YAxis
              axisLine={false}
              tick={{ fill: "var(--muted)", fontSize: 11 }}
              tickLine={false}
              yAxisId="l"
            />
            <YAxis
              axisLine={false}
              orientation="right"
              tick={{ fill: "var(--muted)", fontSize: 11 }}
              tickLine={false}
              yAxisId="r"
            />
            <Tooltip
              contentStyle={{
                background: "var(--overlay)",
                border: "none",
                borderRadius: 6,
                boxShadow: "var(--overlay-shadow)",
                color: "var(--foreground)",
                fontSize: 12,
              }}
              cursor={{ fill: "var(--surface-secondary)" }}
              formatter={(v, name) => [`AED ${v}k`, name === "collected" ? "Collected" : "Overdue"]}
            />
            <Bar dataKey="collected" fill="var(--mark)" radius={[3, 3, 0, 0]} yAxisId="l" />
            <Line
              dataKey="overdue"
              dot={{ r: 3 }}
              stroke="var(--warning)"
              strokeWidth={2.5}
              type="monotone"
              yAxisId="r"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div aria-hidden className="flex gap-4 text-[11px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded-[2px] bg-mark" /> Collected (left axis)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-warning" /> Overdue (right axis)
        </span>
      </div>
    </figure>
  );
}

/** Attendance heatmap + collected/overdue chart, from fixture-style demo data. */
export function AcademyCharts() {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Heatmap />
      <Revenue />
    </div>
  );
}
