import type { NormBand, TrendDirection } from "@academorix/domain";
import { NORM_BAND_LABEL } from "@academorix/domain";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Minus } from "@gravity-ui/icons";
import { Chip, Label, ListBox, Select } from "@heroui/react";
import { clsx } from "clsx";

/*
 * Shared bits for the Development pages: norm band chips, trend arrows, a sparkline and a
 * plain single-choice select (no "All" option, unlike FilterSelect).
 */

const BAND_TONE: Record<NormBand, "success" | "accent" | "default" | "warning" | "danger"> = {
  excellent: "success",
  above: "accent",
  average: "default",
  below: "warning",
  well_below: "danger",
};

export function BandChip({
  band,
  percentile,
}: {
  band: NormBand | null;
  percentile?: number | null;
}) {
  if (!band) return <span className="type-small text-muted">—</span>;
  return (
    <Chip color={BAND_TONE[band]} size="sm" variant="soft">
      <Chip.Label>
        {NORM_BAND_LABEL[band]}
        {percentile != null ? <span className="tabular-nums"> · P{percentile}</span> : null}
      </Chip.Label>
    </Chip>
  );
}

const TREND: Record<TrendDirection, { icon: typeof ArrowRight; label: string; className: string }> =
  {
    improving: { icon: ArrowUpRight, label: "Improving", className: "text-success" },
    steady: { icon: ArrowRight, label: "Steady", className: "text-muted" },
    declining: { icon: ArrowDownRight, label: "Declining", className: "text-danger" },
    insufficient: { icon: Minus, label: "Not enough results", className: "text-muted" },
  };

export function TrendMark({
  direction,
  showLabel,
}: {
  direction: TrendDirection;
  showLabel?: boolean;
}) {
  const t = TREND[direction];
  const I = t.icon;
  return (
    <span className={clsx("inline-flex items-center gap-1", t.className)} title={t.label}>
      <I aria-hidden className="size-3.5" />
      {showLabel ? (
        <span className="type-small">{t.label}</span>
      ) : (
        <span className="sr-only">{t.label}</span>
      )}
    </span>
  );
}

/**
 * A small line of results over time. `lowerIsBetter` flips the axis so "up" always means
 * better; PBs get a filled dot.
 */
export function Sparkline({
  points,
  lowerIsBetter,
  label,
  width = 160,
  height = 40,
}: {
  points: readonly { value: number; pb?: boolean }[];
  lowerIsBetter: boolean;
  label: string;
  width?: number;
  height?: number;
}) {
  if (points.length === 0) return <span className="type-small text-muted">No results yet</span>;
  const vals = points.map((p) => p.value);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const pad = 4;
  const x = (i: number) =>
    points.length === 1 ? width / 2 : pad + (i * (width - 2 * pad)) / (points.length - 1);
  const y = (v: number) => {
    const t = (v - min) / span;
    const up = lowerIsBetter ? 1 - t : t;
    return height - pad - up * (height - 2 * pad);
  };
  const d = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`)
    .join(" ");
  return (
    <svg
      aria-label={label}
      className="overflow-visible"
      height={height}
      role="img"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
    >
      <path
        className="stroke-(--accent)"
        d={d}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
      />
      {points.map((p, i) => (
        <circle
          key={i}
          className={p.pb ? "fill-(--accent)" : "fill-(--surface) stroke-(--accent)"}
          cx={x(i)}
          cy={y(p.value)}
          r={p.pb ? 3.5 : 2.5}
          strokeWidth={1.5}
        />
      ))}
    </svg>
  );
}

/** A labelled single choice (no "All"), e.g. the team or test picker. */
export function PickSelect({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: string | null;
  onChange: (value: string) => void;
  options: readonly { id: string; label: string }[];
  className?: string;
}) {
  return (
    <Select
      className={className ?? "w-full sm:w-60"}
      value={value}
      onChange={(k) => k !== null && onChange(String(k))}
    >
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {options.map((o) => (
            <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
              {o.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

/** "1:04.10" / "3.42 s" delta, signed so "+" is always better. */
export function formatImprovement(
  value: number | null,
  unit: string,
  lowerIsBetter: boolean,
): string {
  if (value === null) return "";
  const n = Math.abs(value);
  return `${lowerIsBetter ? "−" : "+"}${n.toFixed(n < 10 ? 2 : 0)} ${unit}`;
}
