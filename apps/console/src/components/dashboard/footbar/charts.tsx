import type { DistanceSplit } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { clsx } from "clsx";
import { useState } from "react";

import { InlineDisclosure } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { formatShortDate, formatTime } from "../format";
import { formatDuration } from "./units";
import { useUnitFormat } from "./use-units";

/*
 * Small hand-built SVG charts for wearable data (the Pro chart components need
 * recharts, which the console doesn't ship). Brand data rules: thin bars with rounded
 * data-ends on a baseline, recessive grid, text in text tokens, never volt for data,
 * tabular numerals, and a table view for every chart.
 */

const INTENSITY = [
  { key: "walkM", label: "console.development.footbar.charts.walk", fill: "var(--separator)" },
  {
    key: "runM",
    label: "console.development.footbar.charts.run",
    fill: "color-mix(in oklab, var(--success) 45%, transparent)",
  },
  { key: "sprintM", label: "console.development.footbar.charts.sprint", fill: "var(--success)" },
] as const;

function Legend({ items }: { items: readonly { label: string; fill: string }[] }) {
  return (
    <ul className="type-small flex flex-wrap gap-3 text-muted">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-xs" style={{ background: i.fill }} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

function TableToggle({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: readonly string[];
  rows: readonly (readonly string[])[];
}) {
  const t = useT();
  return (
    <InlineDisclosure
      className="mt-2 type-small"
      label={t("console.development.footbar.charts.showTable")}
    >
      <table className="mt-2 w-full tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="type-caption text-muted">
            {head.map((h, i) => (
              <th
                key={h}
                className={clsx("py-1 font-semibold", i ? "text-end" : "text-start")}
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
    </InlineDisclosure>
  );
}

/** Distance per 5-minute slice, stacked walk / run / sprint. */
export function SplitsChart({ splits }: { splits: readonly DistanceSplit[] }) {
  const { formatDistance } = useUnitFormat();
  const t = useT();
  const [hover, setHover] = useState<number | null>(null);
  if (!splits.length)
    return (
      <p className="type-small text-muted">{t("console.development.footbar.charts.noSplits")}</p>
    );
  const W = 640;
  const H = 160;
  const PAD = { top: 8, bottom: 20, left: 36, right: 4 };
  const totals = splits.map((s) => s.walkM + s.runM + s.sprintM);
  const max = Math.max(100, ...totals);
  const top = Math.ceil(max / 100) * 100;
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const slot = innerW / splits.length;
  const bar = Math.max(2, Math.min(18, slot * 0.6));
  const y = (m: number) => PAD.top + innerH - (m / top) * innerH;
  const start = Date.parse(splits[0]!.startsAt);
  const minuteOf = (s: DistanceSplit) => Math.round((Date.parse(s.startsAt) - start) / 60_000);
  const h = hover === null ? null : splits[hover]!;

  return (
    <figure className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Legend items={INTENSITY.map((i) => ({ label: t(i.label), fill: i.fill }))} />
        <p aria-live="polite" className="type-small min-h-5 text-muted tabular-nums">
          {h
            ? t("console.development.footbar.charts.splitHover", {
                from: minuteOf(h),
                to: minuteOf(h) + 5,
                total: formatDistance(h.walkM + h.runM + h.sprintM),
                sprint: formatDistance(h.sprintM),
              })
            : t("console.development.footbar.charts.hoverHint")}
        </p>
      </div>
      <svg
        aria-label={t("console.development.footbar.charts.splitsAria", {
          count: splits.length,
          peak: formatDistance(Math.max(...totals)),
        })}
        className="h-auto w-full"
        role="img"
        viewBox={`0 0 ${W} ${H}`}
        onMouseLeave={() => setHover(null)}
      >
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line
              stroke="var(--separator)"
              strokeWidth={1}
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(top * f)}
              y2={y(top * f)}
            />
            <text
              className="fill-(--muted) text-[10px] tabular-nums"
              dominantBaseline="middle"
              textAnchor="end"
              x={PAD.left - 6}
              y={y(top * f)}
            >
              {Math.round(top * f)} m
            </text>
          </g>
        ))}
        {splits.map((s, i) => {
          const x = PAD.left + i * slot + (slot - bar) / 2;
          let acc = 0;
          return (
            <g
              key={s.startsAt}
              onMouseEnter={() => setHover(i)}
              opacity={hover === null || hover === i ? 1 : 0.55}
            >
              <rect
                fill="transparent"
                height={innerH}
                width={slot}
                x={PAD.left + i * slot}
                y={PAD.top}
              />
              {INTENSITY.map((band) => {
                const v = s[band.key];
                const y0 = y(acc);
                acc += v;
                const y1 = y(acc);
                return v > 0 ? (
                  <rect
                    key={band.key}
                    fill={band.fill}
                    height={Math.max(0, y0 - y1)}
                    rx={1.5}
                    width={bar}
                    x={x}
                    y={y1}
                  />
                ) : null;
              })}
              {i % Math.max(1, Math.ceil(splits.length / 8)) === 0 ? (
                <text
                  className="fill-(--muted) text-[10px] tabular-nums"
                  textAnchor="middle"
                  x={x + bar / 2}
                  y={H - 6}
                >
                  {minuteOf(s)}′
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <TableToggle
        caption={t("console.development.footbar.charts.splitsCaption")}
        head={[
          t("console.development.footbar.charts.from"),
          t("console.development.footbar.charts.walk"),
          t("console.development.footbar.charts.run"),
          t("console.development.footbar.charts.sprint"),
          t("console.development.footbar.charts.total"),
        ]}
        rows={splits.map((s, i) => [
          t("console.development.footbar.charts.minutes", { minutes: minuteOf(s) }),
          formatDistance(s.walkM),
          formatDistance(s.runM),
          formatDistance(s.sprintM),
          formatDistance(totals[i]!),
        ])}
      />
    </figure>
  );
}

/** Weekly distance as mini-bars (oldest first) for a table cell. */
export function WeeklyMiniBars({
  weeks,
}: {
  weeks: readonly { weekStart: string; distanceM: number }[];
}) {
  const { formatDistance } = useUnitFormat();
  const t = useT();
  const max = Math.max(1, ...weeks.map((w) => w.distanceM));
  const H = 24;
  const bw = 6;
  const gap = 3;
  const label = weeks
    .map((w) =>
      t("console.development.footbar.charts.weekOf", {
        date: formatShortDate(w.weekStart),
        distance: formatDistance(w.distanceM),
      }),
    )
    .join(", ");
  return (
    <svg
      aria-label={t("console.development.footbar.charts.weeklyAria", { weeks: label })}
      height={H}
      role="img"
      width={weeks.length * (bw + gap)}
    >
      {weeks.map((w, i) => {
        const h = w.distanceM > 0 ? Math.max(2, (w.distanceM / max) * H) : 1;
        return (
          <rect
            key={w.weekStart}
            fill={w.distanceM > 0 ? "var(--success)" : "var(--separator)"}
            height={h}
            rx={1.5}
            width={bw}
            x={i * (bw + gap)}
            y={H - h}
          >
            <title>
              {t("console.development.footbar.charts.weekOf", {
                date: formatShortDate(w.weekStart),
                distance: formatDistance(w.distanceM),
              })}
            </title>
          </rect>
        );
      })}
    </svg>
  );
}

/** EPTS speed bands as horizontal bars (time in each band). */
export function SpeedBands({
  bands,
}: {
  bands: readonly { key: string; label: string; seconds: number; meters: number }[];
}) {
  const { formatDistance } = useUnitFormat();
  const max = Math.max(1, ...bands.map((b) => b.seconds));
  return (
    <ul className="space-y-2">
      {bands.map((b) => (
        <li key={b.key} className="grid grid-cols-[9rem_1fr_auto] items-center gap-3 type-small">
          <span className="truncate">{b.label}</span>
          <span aria-hidden className="h-2 rounded-full bg-surface-secondary">
            <span
              className="block h-2 rounded-full bg-success"
              style={{ width: `${Math.max(2, (b.seconds / max) * 100)}%` }}
            />
          </span>
          <span className="type-small text-end text-muted tabular-nums">
            {formatDuration(b.seconds)} · {formatDistance(b.meters)}
          </span>
        </li>
      ))}
    </ul>
  );
}

const PHASE_LABEL: Record<string, AcademorixMessageKey> = {
  beg: "console.development.footbar.charts.phase.kickOff",
  ht: "console.development.footbar.charts.phase.halfTime",
  pp: "console.development.footbar.charts.phase.secondHalf",
  end: "console.development.footbar.charts.phase.fullTime",
};
/** A game phase's word, translated; an unknown code is shown as-is. */
export function usePhaseLabel() {
  const t = useT();
  return (p: string) => {
    const key = PHASE_LABEL[p];
    return key ? t(key) : p;
  };
}

/** Game phases on the session's time axis. */
export function PhasesTimeline({
  phases,
  shots,
  startsAt,
  endsAt,
}: {
  phases: readonly { at: string; phase: string }[];
  shots: readonly { at: string; speedMps: number }[];
  startsAt: string;
  endsAt: string;
}) {
  const { formatSpeed } = useUnitFormat();
  const t = useT();
  const phaseLabel = usePhaseLabel();
  const s0 = Date.parse(startsAt);
  const span = Math.max(1, Date.parse(endsAt) - s0);
  const pos = (at: string) =>
    `${Math.min(100, Math.max(0, ((Date.parse(at) - s0) / span) * 100))}%`;
  const minute = (at: string) => Math.round((Date.parse(at) - s0) / 60_000);
  if (!phases.length && !shots.length)
    return (
      <p className="type-small text-muted">{t("console.development.footbar.charts.noPhases")}</p>
    );
  return (
    <div className="space-y-3">
      <div aria-hidden className="relative mx-2 h-10">
        <div className="absolute inset-x-0 top-5 h-0.5 rounded-full bg-separator" />
        {phases.map((p) => (
          <span
            key={`${p.phase}-${p.at}`}
            className="absolute top-3 -translate-x-1/2 flex flex-col items-center"
            // rtl-physical: a session timeline is a time axis — it runs left→right in Arabic too
            style={{ left: pos(p.at) }}
          >
            <span className="size-4 rounded-full border-2 border-background bg-foreground" />
          </span>
        ))}
        {shots.map((s, i) => (
          <span
            key={`${s.at}-${i}`}
            className="absolute top-[18px] size-2 -translate-x-1/2 rounded-full bg-success"
            // rtl-physical: same time axis as the phases above
            style={{ left: pos(s.at) }}
          />
        ))}
      </div>
      <ol className="flex flex-wrap gap-x-5 gap-y-1 type-small">
        {phases.map((p) => (
          <li key={`${p.phase}-${p.at}`} className="tabular-nums">
            <span className="font-medium">{phaseLabel(p.phase)}</span>{" "}
            <span className="text-muted">
              {minute(p.at)}′ · {formatTime(p.at)}
            </span>
          </li>
        ))}
      </ol>
      {shots.length ? (
        <p className="type-small text-muted">
          <span aria-hidden className="me-1 inline-block size-2 rounded-full bg-success" />
          {t("console.development.footbar.charts.shotsLine", {
            count: shots.length,
            speed: formatSpeed(Math.max(...shots.map((s) => s.speedMps))),
          })}
        </p>
      ) : null}
    </div>
  );
}
