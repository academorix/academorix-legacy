
import type { AdminOverview } from "@academorix/api";
import { currencyExponent, formatMoney, sport, type Money } from "@academorix/domain";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { formatMonth, formatMonthYear, formatShortDate, percent } from "./format";
import { programmeColor, programmeOf } from "./programme";

/*
 * Small hand-built SVG charts (the Pro chart components need recharts, which this
 * app doesn't ship yet — see TASKS.md Requests). Marks follow the brand's data rules:
 * 2px lines, thin bars with 4px rounded data-ends on a baseline, recessive grid,
 * text in text tokens (never the series colour), a hover layer, and a table view.
 */

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

function Tooltip({ x, children, width }: { x: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(x, 70), Math.max(width - 70, 70));
  return (
    <div
      className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md bg-overlay px-2.5 py-1.5 text-xs whitespace-nowrap text-overlay-foreground shadow-overlay"
      style={{ left }}
    >
      {children}
    </div>
  );
}

function TableView({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: string[];
  rows: ReactNode[][];
}) {
  return (
    <details className="mt-2 text-sm">
      <summary className="type-small cursor-pointer text-muted select-none">Show as table</summary>
      <table className="type-data mt-2 w-full text-start">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-xs text-muted">
            {head.map((h, i) => (
              <th
                key={h}
                className={i ? "py-1 text-end font-semibold" : "py-1 text-start font-semibold"}
                scope="col"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-separator">
              {r.map((c, j) =>
                j === 0 ? (
                  <th key={j} className="py-1 text-start font-normal" scope="row">
                    {c}
                  </th>
                ) : (
                  <td key={j} className="py-1 text-end">
                    {c}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

const PAD = { top: 12, right: 24, bottom: 24, left: 40 };

// --- attendance trend (single series → no legend; the panel title names it) -------------
export function AttendanceTrend({ data }: { data: AdminOverview["attendanceByWeek"] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = 200;
  const iw = Math.max(width - PAD.left - PAD.right, 0);
  const ih = height - PAD.top - PAD.bottom;
  const step = data.length > 1 ? iw / (data.length - 1) : 0;
  const x = (i: number) => PAD.left + i * step;
  const y = (v: number) => PAD.top + ih - (v / 100) * ih;

  // Break the line at weeks with no confirmed registers.
  const segments: { i: number; v: number }[][] = [];
  let cur: { i: number; v: number }[] = [];
  data.forEach((d, i) => {
    if (d.rate === null) {
      if (cur.length) segments.push(cur);
      cur = [];
    } else cur.push({ i, v: d.rate });
  });
  if (cur.length) segments.push(cur);

  const summary = data.map((d) => `${formatShortDate(d.weekStart)}: ${percent(d.rate)}`).join(", ");

  return (
    <div>
      <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
        {width > 0 ? (
          <svg
            aria-label={`Weekly attendance, last ${data.length} weeks. ${summary}`}
            height={height}
            role="img"
            width={width}
          >
            {[0, 25, 50, 75, 100].map((t) => (
              <g key={t}>
                <line
                  stroke="var(--separator)"
                  x1={PAD.left}
                  x2={width - PAD.right}
                  y1={y(t)}
                  y2={y(t)}
                />
                <text
                  className="fill-muted text-[11px] tabular-nums"
                  dominantBaseline="middle"
                  textAnchor="end"
                  x={PAD.left - 8}
                  y={y(t)}
                >
                  {t}%
                </text>
              </g>
            ))}
            {data.map((d, i) => (
              <text
                key={d.weekStart}
                className="fill-muted text-[11px]"
                textAnchor="middle"
                x={x(i)}
                y={height - 6}
              >
                {i % 2 === data.length % 2 || width > 520 ? formatShortDate(d.weekStart) : ""}
              </text>
            ))}
            {segments.map((seg, k) => (
              <g key={k}>
                {seg.length > 1 ? (
                  <path
                    d={`M${x(seg[0]!.i)},${y(0)} ${seg.map((p) => `L${x(p.i)},${y(p.v)}`).join(" ")} L${x(seg[seg.length - 1]!.i)},${y(0)} Z`}
                    fill="var(--mark)"
                    fillOpacity={0.12}
                  />
                ) : null}
                <path
                  d={seg.map((p, j) => `${j ? "L" : "M"}${x(p.i)},${y(p.v)}`).join(" ")}
                  fill="none"
                  stroke="var(--mark)"
                  strokeLinejoin="round"
                  strokeWidth={2}
                />
              </g>
            ))}
            {hover !== null ? (
              <line
                stroke="var(--border)"
                strokeDasharray="3 3"
                x1={x(hover)}
                x2={x(hover)}
                y1={PAD.top}
                y2={PAD.top + ih}
              />
            ) : null}
            {data.map((d, i) =>
              d.rate === null ? null : (
                <circle
                  key={d.weekStart}
                  cx={x(i)}
                  cy={y(d.rate)}
                  fill="var(--mark)"
                  r={hover === i ? 5 : 3.5}
                  stroke="var(--surface)"
                  strokeWidth={2}
                />
              ),
            )}
            {data.map((d, i) => (
              <rect
                key={d.weekStart}
                fill="transparent"
                height={ih + PAD.top}
                width={Math.max(step, 24)}
                x={x(i) - Math.max(step, 24) / 2}
                y={0}
                onMouseEnter={() => setHover(i)}
              />
            ))}
          </svg>
        ) : (
          <div style={{ height }} />
        )}
        {hover !== null && data[hover] ? (
          <Tooltip width={width} x={x(hover)}>
            <span className="text-muted">Week of {formatShortDate(data[hover]!.weekStart)}</span>{" "}
            <span className="font-semibold tabular-nums">
              {data[hover]!.rate === null ? "No registers" : `${data[hover]!.rate}%`}
            </span>
          </Tooltip>
        ) : null}
      </div>
      <TableView
        caption="Weekly attendance"
        head={["Week of", "Attendance"]}
        rows={data.map((d) => [formatShortDate(d.weekStart), percent(d.rate)])}
      />
    </div>
  );
}

// --- revenue: collected vs invoiced (two series → legend + table) -------------------------
function niceStep(maxMinor: number, currency: string): number {
  const unit = 10 ** currencyExponent(currency);
  const maxMajor = Math.max(maxMinor / unit, 1);
  const raw = maxMajor / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  return Math.max(Math.round(step * unit), 1);
}

function roundedTopBar(x: number, y: number, w: number, h: number, r = 4) {
  if (h <= 0) return "";
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

const SERIES = [
  { key: "invoiced", label: "Invoiced", fill: "var(--muted)", opacity: 0.4 },
  { key: "collected", label: "Collected", fill: "var(--mark)", opacity: 1 },
] as const;

export function RevenueChart({ data }: { data: AdminOverview["revenueByMonth"] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const currency = data[0]?.collected.currency ?? "AED";
  const height = 220;
  const left = 64;
  const iw = Math.max(width - left - PAD.right, 0);
  const ih = height - PAD.top - PAD.bottom;
  const max = Math.max(
    1,
    ...data.flatMap((d) => [d.collected.amountMinor, d.invoiced.amountMinor]),
  );
  const step = niceStep(max, currency);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const y = (v: number) => PAD.top + ih - (v / top) * ih;
  const band = data.length ? iw / data.length : 0;
  const barW = Math.min(18, Math.max(6, (band - 12) / 2 - 1));
  const m = (amountMinor: number): Money => ({ amountMinor, currency });

  return (
    <div>
      <ul aria-label="Legend" className="mb-2 flex flex-wrap gap-4 text-xs text-muted">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2.5 rounded-[2px]"
              style={{ background: s.fill, opacity: s.opacity }}
            />
            {s.label}
          </li>
        ))}
      </ul>
      <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
        {width > 0 ? (
          <svg
            aria-label={`Revenue by month, collected versus invoiced. ${data
              .map(
                (d) =>
                  `${formatMonthYear(d.month)}: collected ${formatMoney(d.collected)}, invoiced ${formatMoney(d.invoiced)}`,
              )
              .join("; ")}`}
            height={height}
            role="img"
            width={width}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line
                  stroke="var(--separator)"
                  x1={left}
                  x2={width - PAD.right}
                  y1={y(t)}
                  y2={y(t)}
                />
                <text
                  className="fill-muted text-[11px] tabular-nums"
                  dominantBaseline="middle"
                  textAnchor="end"
                  x={left - 8}
                  y={y(t)}
                >
                  {formatMoney(m(t))}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx = left + band * i + band / 2;
              return (
                <g key={d.month}>
                  {hover === i ? (
                    <rect
                      fill="var(--surface-secondary)"
                      height={ih}
                      rx={4}
                      width={band - 4}
                      x={cx - band / 2 + 2}
                      y={PAD.top}
                    />
                  ) : null}
                  {SERIES.map((s, k) => {
                    const v = d[s.key].amountMinor;
                    const bx = cx - barW - 1 + k * (barW + 2);
                    return (
                      <path
                        key={s.key}
                        d={roundedTopBar(bx, y(v), barW, y(0) - y(v))}
                        fill={s.fill}
                        fillOpacity={s.opacity}
                      />
                    );
                  })}
                  <text
                    className="fill-muted text-[11px]"
                    textAnchor="middle"
                    x={cx}
                    y={height - 6}
                  >
                    {formatMonth(d.month)}
                  </text>
                  <rect
                    fill="transparent"
                    height={ih + PAD.top}
                    width={band}
                    x={cx - band / 2}
                    y={0}
                    onMouseEnter={() => setHover(i)}
                  />
                </g>
              );
            })}
          </svg>
        ) : (
          <div style={{ height }} />
        )}
        {hover !== null && data[hover] ? (
          <Tooltip width={width} x={left + band * hover + band / 2}>
            <p className="font-semibold">{formatMonthYear(data[hover]!.month)}</p>
            <p className="tabular-nums">
              <span className="text-muted">Collected</span> {formatMoney(data[hover]!.collected)}
            </p>
            <p className="tabular-nums">
              <span className="text-muted">Invoiced</span> {formatMoney(data[hover]!.invoiced)}
            </p>
          </Tooltip>
        ) : null}
      </div>
      <TableView
        caption="Revenue by month"
        head={["Month", "Collected", "Invoiced"]}
        rows={data.map((d) => [
          formatMonthYear(d.month),
          formatMoney(d.collected),
          formatMoney(d.invoiced),
        ])}
      />
    </div>
  );
}

// --- athletes by sport: labelled horizontal bars in programme colours ---------------------
export function SportBreakdown({ data }: { data: AdminOverview["athletesBySport"] }) {
  const rows = [...data].sort((a, b) => b.athletes - a.athletes);
  const max = Math.max(1, ...rows.map((r) => r.athletes));
  const total = rows.reduce((s, r) => s + r.athletes, 0);
  return (
    <table className="w-full">
      <caption className="sr-only">Athletes by sport ({total} enrolments)</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Sport</th>
          <th scope="col">Athletes</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.sportKey}>
            <th className="w-28 py-1.5 pe-3 text-start text-sm font-medium" scope="row">
              {sport(r.sportKey).name}
            </th>
            <td className="py-1.5">
              <div className="flex items-center gap-2">
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-secondary">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${(r.athletes / max) * 100}%`,
                      background: programmeColor(programmeOf(r.sportKey)),
                    }}
                  />
                </div>
                <span className="type-data w-8 text-end text-sm">{r.athletes}</span>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
