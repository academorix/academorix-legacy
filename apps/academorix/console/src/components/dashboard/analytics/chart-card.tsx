import { EmptyState } from "@/components/platform/empty-state";
import { ArrowUpRightFromSquare } from "@gravity-ui/icons";
import { Widget } from "@heroui-pro/react/widget";
import { Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { ErrorNote } from "../ui";

/*
 * The frame every analytics chart sits in (a HeroUI Pro Widget): title, legend, the drill-down
 * to the report, and the four states — loading, error (with retry), empty and data. `summary`
 * is the chart in one sentence for screen readers; the chart itself is aria-hidden.
 */

/**
 * The chart behind its summary: aria-hidden, and nothing inside it in the tab order (recharts
 * makes its SVG surface focusable — axe aria-hidden-focus). Not `inert`: hover tooltips stay.
 */
function HiddenChart({ hidden, children }: { hidden: boolean; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!hidden || !el) return;
    const untab = () =>
      el
        .querySelectorAll<HTMLElement>('[tabindex]:not([tabindex="-1"])')
        .forEach((n) => n.setAttribute("tabindex", "-1"));
    untab();
    // The chart draws after it measures its container, and redraws on resize.
    const watch = new MutationObserver(untab);
    watch.observe(el, { subtree: true, childList: true, attributeFilter: ["tabindex"] });
    return () => watch.disconnect();
  }, [hidden]);
  return (
    <div ref={ref} aria-hidden={hidden || undefined}>
      {children}
    </div>
  );
}

export interface LegendItem {
  label: string;
  color: string;
}

export interface ChartCardProps {
  title: string;
  description?: string;
  legend?: readonly LegendItem[];
  /** The report behind the chart. */
  href?: string;
  hrefLabel?: string;
  isLoading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyHint?: string;
  /** The chart in words ("Attendance rose from 81% to 87% over 12 weeks"). */
  summary?: string;
  children?: ReactNode;
  height?: number;
  className?: string;
}

export function ChartCard({
  title,
  description,
  legend,
  href,
  hrefLabel,
  isLoading,
  error,
  onRetry,
  isEmpty,
  emptyTitle,
  emptyHint,
  summary,
  children,
  height = 220,
  className,
}: ChartCardProps) {
  const t = useT();
  return (
    <Widget className={clsx("min-w-0", className)}>
      <Widget.Header className="flex-wrap gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-col">
          <Widget.Title>{title}</Widget.Title>
          {description ? <Widget.Description>{description}</Widget.Description> : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {legend && legend.length > 1 && !error && !isEmpty ? (
            <Widget.Legend>
              {legend.map((l) => (
                <Widget.LegendItem key={l.label} color={l.color}>
                  {l.label}
                </Widget.LegendItem>
              ))}
            </Widget.Legend>
          ) : null}
          {href ? (
            <Link
              className="type-small inline-flex min-h-8 items-center gap-1 font-semibold text-link underline-offset-4 hover:underline"
              to={href}
            >
              {hrefLabel ?? t("console.analytics.openReport")}
              <ArrowUpRightFromSquare aria-hidden className="size-3.5 rtl:-scale-x-100" />
            </Link>
          ) : null}
        </div>
      </Widget.Header>
      <Widget.Content className="min-w-0">
        {error ? (
          <ErrorNote error={error} onRetry={onRetry} />
        ) : isLoading ? (
          <div
            aria-busy="true"
            aria-label={t("console.analytics.loading")}
            className="flex flex-col justify-end gap-2"
            role="status"
            style={{ height }}
          >
            <Skeleton className="h-full w-full" />
          </div>
        ) : isEmpty ? (
          <EmptyState title={emptyTitle ?? t("console.analytics.empty")} why={emptyHint} />
        ) : (
          <figure className="m-0 min-w-0">
            {summary ? <figcaption className="sr-only">{summary}</figcaption> : null}
            <HiddenChart hidden={!!summary}>{children}</HiddenChart>
          </figure>
        )}
      </Widget.Content>
    </Widget>
  );
}
