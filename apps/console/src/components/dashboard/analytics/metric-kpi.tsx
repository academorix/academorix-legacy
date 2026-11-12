import { ArrowDown, ArrowRight, ArrowUp } from "@gravity-ui/icons";
import { KPI } from "@heroui-pro/react/kpi";
import { TrendChip } from "@heroui-pro/react/trend-chip";
import { Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { useT } from "@/lib/i18n";

import { useMetricFormat, type GoodWhen, type MetricKind } from "./format";

/*
 * One metric: the value, its change against the previous period (a TrendChip whose colour
 * says better / worse and whose arrow says up / down — not the same thing for "overdue"), an
 * optional sparkline, and a drill-down. The whole tile is the target (a stretched link or
 * toggle button), so the value, label and change are read as one sentence.
 */

export interface MetricKpiProps {
  label: string;
  /** Null renders "—" (nothing countable yet), undefined a skeleton. */
  value: number | null | undefined;
  kind?: MetricKind;
  /** Money: the ISO currency of `value` (minor units). */
  currency?: string;
  /** The same-length period before, for the change chip. */
  previous?: number | null;
  goodWhen?: GoodWhen;
  /** "vs previous 30 days" — defaults to the generic "vs previous period". */
  comparison?: string;
  /** Replaces the formatted value ("3 / 12"). */
  display?: ReactNode;
  /** A short line under the value. */
  detail?: ReactNode;
  tone?: "danger" | "warning" | "success";
  icon?: ReactNode;
  /** Sparkline points, oldest first; null = no data that period (a gap, not a zero). */
  spark?: readonly (number | null)[];
  /** 0–1: a progress bar under the value. */
  progress?: number | null;
  /**
   * Makes the progress bar an accessible meter (used / cap): its value and the words a screen
   * reader says ("120 of 500 requests (24%)"). Without it the bar is decoration (aria-hidden).
   */
  meter?: { value: number; max: number; valueText: string };
  /** Drill-down: the report or list behind the figure. */
  href?: string;
  /** Filter toggle (list pages); `isActive` marks the applied filter. */
  onPress?: () => void;
  isActive?: boolean;
  /** `lg`: the wall-screen figure (Focus Mode). */
  size?: "md" | "lg";
  className?: string;
}

const TONE_TEXT = { danger: "text-danger", warning: "text-warning", success: "text-success" };
const SPARK_COLOR = { up: "var(--success)", down: "var(--danger)", neutral: "var(--chart-1)" };

export function MetricKpi({
  label,
  value,
  kind = "count",
  currency,
  previous,
  goodWhen = "up",
  comparison,
  display,
  detail,
  tone,
  icon,
  spark,
  progress,
  meter,
  href,
  onPress,
  isActive,
  size = "md",
  className,
}: MetricKpiProps) {
  const t = useT();
  const f = useMetricFormat();
  const loading = value === undefined;
  const text = display ?? f.value(value, kind, currency, { whole: true });
  const delta =
    previous === undefined ? null : f.delta({ value: value ?? null, previous }, kind, goodWhen);
  const vs = comparison ?? t("console.analytics.vsPrevious");
  const Arrow =
    delta?.direction === "up" ? ArrowUp : delta?.direction === "down" ? ArrowDown : ArrowRight;
  const points = spark?.filter((p) => p !== null).length ?? 0;

  // One sentence for assistive tech: "Attendance: 87%, up 3 pts vs previous 30 days".
  const summary = [
    `${label}: ${typeof text === "string" ? text : f.value(value, kind, currency, { whole: true })}`,
    delta
      ? t(
          delta.direction === "up"
            ? "console.analytics.a11y.up"
            : delta.direction === "down"
              ? "console.analytics.a11y.down"
              : "console.analytics.a11y.flat",
          { change: delta.text, comparison: vs },
        )
      : null,
    typeof detail === "string" ? detail : null,
  ]
    .filter(Boolean)
    .join(", ");

  const interactive = !!(href || onPress);
  const target = href ? (
    <Link
      aria-label={t("console.analytics.a11y.open", { summary })}
      className="absolute inset-0 z-10 rounded-inherit outline-none focus-visible:ring-2 focus-visible:ring-focus"
      to={href}
    />
  ) : onPress ? (
    <button
      aria-label={t("console.analytics.a11y.filter", { summary })}
      aria-pressed={!!isActive}
      className="absolute inset-0 z-10 cursor-pointer rounded-inherit outline-none focus-visible:ring-2 focus-visible:ring-focus"
      type="button"
      onClick={onPress}
    />
  ) : null;

  const bar =
    progress === undefined || progress === null ? null : (
      <KPI.Progress
        aria-hidden
        status={tone === "danger" ? "danger" : tone === "warning" ? "warning" : "success"}
        value={Math.max(0, Math.min(100, Math.round(progress * 100)))}
      />
    );
  // KPI.Progress names itself "Progress" with no value text, so the meter is a wrapper carrying
  // the real label and value; the drawn bar inside stays hidden.
  const progressBar =
    bar && meter ? (
      <div
        aria-label={label}
        aria-valuemax={meter.max}
        aria-valuemin={0}
        aria-valuenow={meter.value}
        aria-valuetext={meter.valueText}
        role="meter"
      >
        {bar}
      </div>
    ) : (
      bar
    );

  return (
    <KPI
      aria-busy={loading || undefined}
      className={clsx(
        "relative min-w-0 bg-surface transition-colors",
        interactive && "hover:bg-surface-secondary",
        isActive && "bg-accent-soft hover:bg-accent-soft",
        className,
      )}
      data-active={isActive || undefined}
    >
      {target}
      <KPI.Header aria-hidden={interactive || undefined}>
        {icon ? <span className="text-muted [&>svg]:size-4">{icon}</span> : null}
        {/* KPI.Title / KPI.Value render <dt> / <dd> outside any <dl> (axe dlitem): the same
            slots as term / definition roles. */}
        <span className="kpi__title block truncate" data-slot="kpi-title" role="term">
          {label}
        </span>
      </KPI.Header>
      <KPI.Content aria-hidden={interactive || undefined} className="grid-cols-1">
        <div className="flex min-w-0 flex-col gap-1">
          {loading ? (
            <Skeleton className="h-8 w-20 rounded-sm" />
          ) : (
            // The i18n formatter decides digits, currency and grouping; the kpi__value slot the styling.
            <span
              className={clsx(
                "kpi__value block max-w-full overflow-hidden leading-tight text-ellipsis whitespace-nowrap tabular-nums",
                size === "lg" ? "type-display lg:type-display-xl" : "type-h2",
              )}
              data-slot="kpi-value"
              role="definition"
            >
              {text}
            </span>
          )}
          {delta ? (
            <span className="flex flex-wrap items-center gap-1.5">
              <TrendChip size="sm" trend={delta.tone} variant="soft">
                <TrendChip.Indicator>
                  <Arrow />
                </TrendChip.Indicator>
                <bdi>{delta.text}</bdi>
              </TrendChip>
              <span className="type-small truncate text-muted">{vs}</span>
            </span>
          ) : null}
        </div>
      </KPI.Content>
      {spark && points > 1 ? (
        // rtl-physical: a sparkline's time runs left → right in every language (oldest first).
        // inert: the chart's SVG is focusable, and aria-hidden content must not be (axe).
        <div aria-hidden inert className="-mb-1" dir="ltr">
          <KPI.Chart
            color={SPARK_COLOR[delta?.tone ?? "neutral"]}
            data={spark.map((v) => ({ value: v }))}
            height={32}
            strokeWidth={1.5}
          />
        </div>
      ) : null}
      {progressBar}
      {detail ? (
        <KPI.Footer aria-hidden={interactive || undefined}>
          <span className={clsx("type-small", tone ? TONE_TEXT[tone] : "text-muted")}>
            {detail}
          </span>
        </KPI.Footer>
      ) : null}
    </KPI>
  );
}
