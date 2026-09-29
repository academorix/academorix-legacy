import { KPIGroup } from "@heroui-pro/react/kpi-group";
import { clsx } from "clsx";
import { Children, type ReactNode } from "react";

import { MetricKpi } from "./metric-kpi";

/*
 * A row of MetricKpis on one HeroUI Pro KPIGroup surface. Wide screens: one row with dividers.
 * Narrow screens: a two-column grid (the last odd tile spans both), never a horizontal scroll.
 * Keep it to 3–6 figures — a strip is a summary, the report behind it has the rest.
 */
export function KpiStrip({
  label,
  children,
  className,
}: {
  /** The strip's accessible name ("Academy KPIs"). */
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const count = Children.toArray(children).filter(Boolean).length;
  return (
    <KPIGroup
      aria-label={label}
      className={clsx(
        "grid grid-cols-2 gap-px bg-separator lg:flex lg:gap-0 lg:divide-x lg:divide-separator lg:bg-surface",
        count % 2 === 1 && "[&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-auto",
        count === 1 && "grid-cols-1",
        className,
      )}
      role="group"
    >
      {children}
    </KPIGroup>
  );
}

/** Placeholder strip while the figures load. */
export function KpiStripSkeleton({ count = 4, label }: { count?: number; label: string }) {
  return (
    <KpiStrip label={label}>
      {Array.from({ length: count }, (_, i) => (
        <MetricKpi key={i} label="" value={undefined} />
      ))}
    </KpiStrip>
  );
}
