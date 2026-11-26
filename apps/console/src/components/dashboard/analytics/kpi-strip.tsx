import { Kpi, KpiGroup } from "@/components/platform/kpi";
import type { ReactNode } from "react";

/*
 * A row of MetricKpis: the platform `KpiGroup` (Pro KPIGroup). Kept as the analytics kit's
 * name so callers do not change.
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
  return (
    <KpiGroup className={className} label={label}>
      {children}
    </KpiGroup>
  );
}

/** Placeholder strip while the figures load (skeleton after 300 ms). */
export function KpiStripSkeleton({ count = 4, label }: { count?: number; label: string }) {
  return (
    <KpiGroup label={label}>
      {Array.from({ length: count }, (_, i) => (
        <Kpi key={i} label="" state="loading" />
      ))}
    </KpiGroup>
  );
}
