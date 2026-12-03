import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CircleCheckFill,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { KPIContent, KPIFooter, KPIHeader, KPIProgress, KPIRoot } from "@heroui-pro/react/kpi";
import { KPIGroup } from "@heroui-pro/react/kpi-group";
import { TrendChip } from "@heroui-pro/react/trend-chip";
import { Button, Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import { Children, lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { useT } from "../i18n";

import { Figure } from "./figure";
import {
  KPI_SKELETON_DELAY_MS,
  kpiFigureText,
  kpiIsInteractive,
  kpiPhase,
  kpiSummary,
  kpiValueKind,
  type KpiState,
} from "./kpi-model";
import { SelectedMark } from "./selected-mark";

/*
 * Kpi (R1-40, ui.md 5f): the one KPI tile. Pro KPI for the surface, `Figure` for the number,
 * Pro TrendChip for the change (an arrow and words, never colour alone). It can filter a list
 * (a pressable with hover, focus, pressed and selected states) or open the report behind it,
 * and it draws every data state: loading (a skeleton only after 300 ms), empty, failed with
 * retry, no access, stale and offline. The value arrives already formatted (`formatMoney`,
 * `format.number`); `MetricKpi` is the adapter that formats numbers. A tone colours the words
 * under the figure and their mark, never the figure itself: the figure stays in the foreground on
 * every board (ACA-2646), and a warning or danger is told by the icon and the words.
 *
 * The board's template tile (ACA-3789) also has a currency prefix beside the big number
 * (`prefix`: "AED" small, "41,047" big) and a verified tick beside the label (`verified`: the
 * tick with its words, never the tick alone).
 */

export type { KpiState };

export interface KpiTrend {
  /** Signed, formatted ("+3 pts", "−12%"). */
  text: string;
  /** The arrow: which way the figure moved. */
  direction: "up" | "down" | "flat";
  /** The colour: better, worse or neutral — independent of the arrow. */
  tone: "up" | "down" | "neutral";
  /** "vs previous 30 days". */
  comparison: string;
}

export interface KpiProps {
  label: string;
  /** The formatted figure. Nullish (or `state="empty"`) renders "—" with words. */
  value?: ReactNode;
  /** A plain-text form of `value` for the screen-reader sentence, when `value` is a node. */
  valueText?: string;
  /** Unit after the figure ("pts", "min"). Money is formatted into `value`. */
  unit?: string;
  /**
   * Set small before the figure: the currency code of a money tile ("AED"), so the big number
   * carries the digits only (`MetricKpi currencyPrefix`). Part of the spoken value.
   */
  prefix?: string;
  /**
   * The figure is checked (reconciled with the bank, read from the ledger): a tick beside the
   * label, these words its accessible name and tooltip ("Reconciled"). Words from the caller.
   */
  verified?: string;
  state?: KpiState;
  /** `failed`: the retry action. Without it no retry button is drawn. */
  onRetry?: () => void;
  /** `stale` / `offline`: when it was last right ("Updated 10:42"); defaults to a generic line. */
  staleNote?: string;
  /** `empty`: why there is no figure yet; defaults to a generic line. */
  emptyNote?: string;
  trend?: KpiTrend | null;
  /** Sparkline points, oldest first; null = no data that period (a gap, not a zero). */
  spark?: readonly (number | null)[];
  /** 0–1: a progress bar under the value. */
  progress?: number | null;
  /** Makes the progress bar an accessible meter (used / cap). */
  meter?: { value: number; max: number; valueText: string };
  detail?: ReactNode;
  tone?: "danger" | "warning" | "success";
  icon?: ReactNode;
  /** Drill-down: the report or list behind the figure. */
  href?: string;
  /** "Filters the list": pressing applies the filter this tile counts; `isActive` = applied. */
  onPress?: () => void;
  isActive?: boolean;
  /** `lg`: the wall-screen figure (Focus Mode). */
  size?: "md" | "lg";
  className?: string;
}

/**
 * The sparkline loads on its own (kpi-spark.tsx): importing the Pro KPI parts by name, never the
 * `KPI` compound with its chart, keeps recharts off every route whose tiles have no sparkline.
 */
const KpiSpark = lazy(() => import("./kpi-spark"));

const TONE_TEXT = { danger: "text-danger", warning: "text-warning", success: "text-success" };
const SPARK_COLOR = { up: "var(--success)", down: "var(--danger)", neutral: "var(--chart-1)" };

/** True once `active` has been true for `ms`; goes false the moment `active` does. */
function useAfterDelay(active: boolean, ms: number): boolean {
  const [elapsedFor, setElapsedFor] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setElapsedFor(true), ms);
    return () => {
      clearTimeout(timer);
      setElapsedFor(false);
    };
  }, [active, ms]);
  return active && elapsedFor;
}

export function Kpi({
  label,
  value,
  valueText,
  unit,
  prefix,
  verified,
  state,
  onRetry,
  staleNote,
  emptyNote,
  trend,
  spark,
  progress,
  meter,
  detail,
  tone,
  icon,
  href,
  onPress,
  isActive,
  size = "md",
  className,
}: KpiProps) {
  const t = useT();
  const delayElapsed = useAfterDelay(state === "loading", KPI_SKELETON_DELAY_MS);
  const phase = kpiPhase({
    state,
    hasValue: value !== null && value !== undefined && value !== "",
    delayElapsed,
  });
  const interactive = kpiIsInteractive(phase, { href, onPress });
  const showsFigure = phase === "value" || phase === "stale" || phase === "offline";
  const text = showsFigure ? (valueText ?? (typeof value === "string" ? value : "")) : "";
  const Arrow =
    trend?.direction === "up" ? ArrowUp : trend?.direction === "down" ? ArrowDown : ArrowRight;
  const points = spark?.filter((p) => p !== null).length ?? 0;

  const stateWords =
    phase === "empty"
      ? (emptyNote ?? t("console.kpi.empty"))
      : phase === "failed"
        ? t("console.kpi.failed")
        : phase === "no-access"
          ? t("console.kpi.noAccess")
          : phase === "stale"
            ? (staleNote ?? t("console.kpi.stale"))
            : phase === "offline"
              ? (staleNote ?? t("console.kpi.offline"))
              : null;

  // One sentence for assistive tech: "Attendance: 87%, up 3 pts vs previous 30 days".
  const summary = kpiSummary([
    `${label}: ${showsFigure ? kpiFigureText({ prefix, text, unit }) : (stateWords ?? "")}`,
    showsFigure && verified ? verified : null,
    showsFigure && trend
      ? t(
          trend.direction === "up"
            ? "console.analytics.a11y.up"
            : trend.direction === "down"
              ? "console.analytics.a11y.down"
              : "console.analytics.a11y.flat",
          { change: trend.text, comparison: trend.comparison },
        )
      : null,
    showsFigure && typeof detail === "string" ? detail : null,
    showsFigure && stateWords,
  ]);

  const target = !interactive ? null : href ? (
    <Link
      aria-label={t("console.analytics.a11y.open", { summary })}
      className="absolute inset-0 z-10 rounded-inherit outline-none focus-visible:ring-2 focus-visible:ring-focus"
      to={href}
    />
  ) : (
    <button
      aria-label={t("console.analytics.a11y.filter", { summary })}
      aria-pressed={!!isActive}
      className="absolute inset-0 z-10 cursor-pointer rounded-inherit outline-none focus-visible:ring-2 focus-visible:ring-focus"
      type="button"
      onClick={onPress}
    />
  );

  const bar =
    showsFigure && progress !== undefined && progress !== null ? (
      <KPIProgress
        aria-hidden
        status={tone === "danger" ? "danger" : tone === "warning" ? "warning" : "success"}
        value={Math.max(0, Math.min(100, Math.round(progress * 100)))}
      />
    ) : null;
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

  const figureSize = size === "lg" ? "type-display lg:type-display-xl" : "type-title";
  // Words and chips never take the display face: only a figure does (kpiValueKind).
  const valueKind = kpiValueKind(value);
  const wordsSize = size === "lg" ? "type-h2" : "type-h3";

  return (
    <KPIRoot
      aria-busy={state === "loading" || undefined}
      className={clsx(
        // The board's `.kg-t`: label, figure, change, spark, detail stacked from the top with an
        // 8px gap, 16px padding (the Pro tile centres its content in the free height otherwise).
        "relative min-w-0 gap-2 bg-surface p-4 transition-colors",
        interactive && "hover:bg-surface-secondary active:bg-surface-tertiary",
        isActive && "bg-accent-soft hover:bg-accent-soft",
        className,
      )}
      data-active={isActive || undefined}
      data-state={phase}
    >
      {target}
      <KPIHeader aria-hidden={interactive || undefined} className="mb-0">
        {icon ? <span className="text-muted [&>svg]:size-4">{icon}</span> : null}
        {/* KPI.Title / KPI.Value render <dt> / <dd> outside any <dl> (axe dlitem): the same
            slots as term / definition roles. */}
        <span className="kpi__title block min-w-0 truncate" data-slot="kpi-title" role="term">
          {label}
        </span>
        {/* The verified tick: a shape and its words (tooltip + screen reader), never colour alone. */}
        {verified ? (
          <span
            className="inline-flex shrink-0 text-success"
            data-slot="kpi-verified"
            title={verified}
          >
            <CircleCheckFill aria-hidden className="size-3.5" />
            <span className="sr-only">{verified}</span>
          </span>
        ) : null}
        {/* The applied filter is never the tint alone (WCAG 1.4.1, 1.4.11): its tick shows too. */}
        <SelectedMark className="ms-auto" shown={!!isActive} />
      </KPIHeader>
      <KPIContent
        aria-hidden={interactive || undefined}
        className="flex-none grid-cols-1 items-start"
      >
        <div className="flex min-w-0 flex-col gap-1">
          {phase === "skeleton" ? (
            <Skeleton className="h-8 w-20" />
          ) : phase === "blank" ? (
            <span aria-hidden className="block h-8" />
          ) : showsFigure ? (
            <span
              className="kpi__value flex max-w-full items-baseline gap-1.5 whitespace-nowrap"
              data-slot="kpi-value"
              role="definition"
            >
              {prefix ? (
                <span className="type-small text-muted" data-slot="kpi-prefix">
                  {prefix}
                </span>
              ) : null}
              {valueKind === "figure" ? (
                <Figure className={clsx(figureSize, "whitespace-nowrap")}>{value}</Figure>
              ) : valueKind === "words" ? (
                <span className={clsx(wordsSize, "whitespace-nowrap")}>{value}</span>
              ) : (
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">{value}</span>
              )}
              {unit ? <span className="type-small text-muted">{unit}</span> : null}
            </span>
          ) : (
            <span
              className="kpi__value flex max-w-full items-baseline"
              data-slot="kpi-value"
              role="definition"
            >
              {/* The dash is a mark, the words beside it say why (colour/shape never alone). */}
              <Figure className={clsx(figureSize, "text-muted")}>—</Figure>
              <span className="sr-only">{stateWords}</span>
            </span>
          )}
          {showsFigure && trend ? (
            <span className="flex flex-wrap items-center gap-1.5">
              <TrendChip size="sm" trend={trend.tone} variant="soft">
                <TrendChip.Indicator>
                  <Arrow />
                </TrendChip.Indicator>
                <bdi>{trend.text}</bdi>
              </TrendChip>
              <span className="type-small truncate text-muted">{trend.comparison}</span>
            </span>
          ) : null}
        </div>
      </KPIContent>
      {showsFigure && spark && points > 1 ? (
        // Until the chart arrives, a skeleton band of its height holds its place (no shift).
        // rtl-physical: a sparkline's time runs left → right in every language (oldest first).
        // inert: the chart's SVG is focusable, and aria-hidden content must not be (axe).
        <div aria-hidden inert dir="ltr">
          <Suspense
            fallback={
              <div className="kpi__chart" data-slot="kpi-chart">
                <Skeleton className="h-7 w-full rounded-none" />
              </div>
            }
          >
            <KpiSpark
              color={SPARK_COLOR[trend?.tone ?? "neutral"]}
              data={spark.map((v) => ({ value: v }))}
              height={28}
              strokeWidth={1.5}
            />
          </Suspense>
        </div>
      ) : null}
      {progressBar}
      {phase === "failed" ? (
        <KPIFooter className="mb-0 flex flex-wrap items-center gap-2">
          <span className="type-small text-danger">{stateWords}</span>
          {onRetry ? (
            <Button
              aria-label={t("console.kpi.retryNamed", { label })}
              size="sm"
              variant="secondary"
              onPress={onRetry}
            >
              {t("console.kpi.retry")}
            </Button>
          ) : null}
        </KPIFooter>
      ) : stateWords && phase !== "skeleton" && phase !== "blank" ? (
        <KPIFooter aria-hidden={interactive || undefined} className="mb-0">
          <span className="type-small text-muted">{stateWords}</span>
        </KPIFooter>
      ) : detail ? (
        <KPIFooter aria-hidden={interactive || undefined} className="mb-0">
          <span
            className={clsx(
              "type-small flex items-start gap-1.5",
              tone ? TONE_TEXT[tone] : "text-muted",
            )}
          >
            {/* A warning or danger detail carries a mark too: colour is never the only signal. */}
            {tone === "warning" || tone === "danger" ? (
              <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            ) : null}
            <span className="min-w-0">{detail}</span>
          </span>
        </KPIFooter>
      ) : null}
    </KPIRoot>
  );
}

/**
 * KpiGroup: Tiles on one Pro KPIGroup surface, one size per row. A group is one row with
 * dividers once it is about 212px or more a tile wide (the least a figure and its label keep whole
 * in; the dividers and the card's edge take a few px, so the steps below sit just under 216 a
 * tile). Narrower it is a two-column grid (the last odd tile spans both), never a horizontal
 * scroll. Keep it to two to five figures (board); the report behind has the rest.
 *
 * The width is the group's own (a container query), not the window's. Tailwind needs the classes
 * written out, so the steps are a lookup table, not tokens.
 */
const ROW_AT: Record<number, string> = {
  2: "@min-[424px]:flex @min-[424px]:gap-0 @min-[424px]:divide-x @min-[424px]:divide-separator @min-[424px]:bg-surface",
  3: "@min-[636px]:flex @min-[636px]:gap-0 @min-[636px]:divide-x @min-[636px]:divide-separator @min-[636px]:bg-surface",
  4: "@min-[848px]:flex @min-[848px]:gap-0 @min-[848px]:divide-x @min-[848px]:divide-separator @min-[848px]:bg-surface",
  5: "@min-[1056px]:flex @min-[1056px]:gap-0 @min-[1056px]:divide-x @min-[1056px]:divide-separator @min-[1056px]:bg-surface",
  6: "@min-[1272px]:flex @min-[1272px]:gap-0 @min-[1272px]:divide-x @min-[1272px]:divide-separator @min-[1272px]:bg-surface",
};
const LAST_AUTO_AT: Record<number, string> = {
  3: "@min-[636px]:[&>*:last-child]:col-auto",
  5: "@min-[1056px]:[&>*:last-child]:col-auto",
};

/** Classes that place the group in its parent (spacing, flex and grid item, size): they go on the
 *  container wrapper. Everything else (radius, border, shadow, surface) styles the group itself. */
const PLACEMENT =
  /^(-?m[trblxyse]?-|flex(-|$)|grow|shrink|basis-|w-|min-w-|max-w-|self-|justify-self-|col-|row-|order-|z-)/;

/** Splits a caller's classes: placement for the wrapper, the rest for the KPIGroup surface. */
function splitClasses(className?: string): { placement: string; surface: string } {
  const placement: string[] = [];
  const surface: string[] = [];
  for (const token of (className ?? "").split(/\s+/).filter(Boolean)) {
    const bare = token.slice(token.lastIndexOf(":") + 1).replace(/^!/, "");
    (PLACEMENT.test(bare) ? placement : surface).push(token);
  }
  return { placement: placement.join(" "), surface: surface.join(" ") };
}

export function KpiGroup({
  label,
  children,
  className,
}: {
  /** The group's accessible name ("Academy KPIs"). */
  label: string;
  children: ReactNode;
  /** Surface classes (radius, border, shadow) land on the group; placement classes (margin, flex,
   *  width) land on its container wrapper. */
  className?: string;
}) {
  const count = Children.toArray(children).filter(Boolean).length;
  const rowAt = ROW_AT[Math.min(count, 6)] ?? "";
  const { placement, surface } = splitClasses(className);
  return (
    // The wrapper is the size container: it fills a block parent (w-full) and may shrink in a row.
    <div
      className={clsx(
        "@container min-w-0",
        !/(^|\s)(w-|flex)/.test(placement) && "w-full",
        placement,
      )}
    >
      <KPIGroup
        aria-label={label}
        className={clsx(
          "grid grid-cols-2 gap-px bg-separator",
          rowAt,
          count % 2 === 1 && "[&>*:last-child]:col-span-2",
          count % 2 === 1 && (LAST_AUTO_AT[Math.min(count, 6)] ?? ""),
          count === 1 && "grid-cols-1",
          surface,
        )}
        role="group"
      >
        {children}
      </KPIGroup>
    </div>
  );
}

/** A group of loading tiles (each shows its skeleton after 300 ms). */
export function KpiGroupSkeleton({ count = 4, label }: { count?: number; label: string }) {
  return (
    <KpiGroup label={label}>
      {Array.from({ length: count }, (_, i) => (
        <Kpi key={i} label="" state="loading" />
      ))}
    </KpiGroup>
  );
}
