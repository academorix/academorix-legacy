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

import { fill } from "@/lib/marketing/copy";

import { useSiteCopy } from "../../site/site-copy";
import { Badge } from "../badge";

/**
 * Demo data in the shape of the fixture adapter's academy: deterministic so SSR and the
 * client agree. Attendance is % of expected athletes per day; money is AED thousands.
 */
/** Monday-first; labels come from `Intl` in the page's locale. */
const DAYS = [0, 1, 2, 3, 4, 5, 6] as const;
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

/** `month` is 0-based (January = 0); its label comes from `Intl`. */
const MONTHS = [
  { month: 0, collected: 96, overdue: 11.2 },
  { month: 1, collected: 101, overdue: 10.4 },
  { month: 2, collected: 99, overdue: 9.1 },
  { month: 3, collected: 104, overdue: 8.7 },
  { month: 4, collected: 108, overdue: 7.2 },
  { month: 5, collected: 95, overdue: 6.9 },
  { month: 6, collected: 88, overdue: 6.1 },
  { month: 7, collected: 112, overdue: 5.4 },
  { month: 8, collected: 118, overdue: 4.9 },
];

/** Short weekday (Monday = 0) and month names in the locale, Western digits (`-u-nu-latn`). */
function calendarNames(locale: string) {
  const day = new Intl.DateTimeFormat(`${locale}-u-nu-latn`, { weekday: "short", timeZone: "UTC" });
  const month = new Intl.DateTimeFormat(`${locale}-u-nu-latn`, { month: "short", timeZone: "UTC" });
  return {
    // 2024-01-01 was a Monday.
    days: DAYS.map((d) => day.format(Date.UTC(2024, 0, 1 + d))),
    months: MONTHS.map((m) => ({ ...m, m: month.format(Date.UTC(2024, m.month, 1)) })),
  };
}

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
  const { locale, settings } = useSiteCopy();
  const t = settings.labels.charts;
  const { days } = calendarNames(locale);
  const avg = Math.round(
    HEAT.flat()
      .filter((v) => v > 0)
      .reduce((s, v) => s + v, 0) / HEAT.flat().filter((v) => v > 0).length,
  );
  return (
    <figure className="flex flex-col gap-4 rounded-[6px] bg-surface p-5 shadow-(--surface-shadow)">
      <figcaption className="flex items-start justify-between gap-3">
        <span>
          <span className="block font-semibold">{t.attendanceTitle}</span>
          <span className="text-sm text-muted">{t.attendanceSubtitle}</span>
        </span>
        <Badge tone="example">{settings.labels.common.demoData}</Badge>
      </figcaption>
      <div
        aria-label={fill(t.heatmapLabel, { avg })}
        className="grid grid-cols-[32px_1fr] gap-2"
        role="img"
      >
        <div aria-hidden className="grid grid-rows-7 gap-1 text-[11px] text-muted">
          {DAYS.map((d) => (
            <span key={d} className="flex items-center">
              {days[d]}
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
                  title={
                    v
                      ? fill(t.cellTitle, { day: days[d] ?? "", week: w + 1, value: v })
                      : fill(t.cellEmpty, { day: days[d] ?? "" })
                  }
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div aria-hidden className="flex items-center gap-2 text-[11px] text-muted">
        <span>{t.lower}</span>
        {[20, 40, 60, 80, 100].map((o) => (
          <span key={o} className="size-3 rounded-[2px] bg-mark" style={{ opacity: o / 100 }} />
        ))}
        <span>{t.higher}</span>
        <span className="ms-3 size-3 rounded-[2px] bg-[repeating-linear-gradient(45deg,var(--separator)_0_2px,transparent_2px_6px)]" />
        <span>{t.noSessions}</span>
      </div>
    </figure>
  );
}

function Revenue() {
  const { locale, settings } = useSiteCopy();
  const t = settings.labels.charts;
  const { months } = calendarNames(locale);
  return (
    <figure className="flex flex-col gap-4 rounded-[6px] bg-surface p-5 shadow-(--surface-shadow)">
      <figcaption className="flex items-start justify-between gap-3">
        <span>
          <span className="block font-semibold">{t.revenueTitle}</span>
          <span className="text-sm text-muted">{t.revenueSubtitle}</span>
        </span>
        <Badge tone="example">{settings.labels.common.demoData}</Badge>
      </figcaption>
      <div aria-label={t.revenueLabel} className="h-[240px] w-full" role="img">
        <ResponsiveContainer height="100%" width="100%">
          <ComposedChart data={months} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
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
              formatter={(v, name) => [
                fill(t.thousands, { value: String(v) }),
                name === "collected" ? t.collected : t.overdue,
              ]}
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
          <span className="size-3 rounded-[2px] bg-mark" /> {t.collectedLegend}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-warning" /> {t.overdueLegend}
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
