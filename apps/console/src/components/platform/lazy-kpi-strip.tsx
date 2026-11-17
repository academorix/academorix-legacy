import { Skeleton } from "@heroui/react";
import { clsx } from "clsx";
import { lazy, Suspense } from "react";

import type { ResourceKpiTile } from "./resource-kpi-strip";

// HeroUI Pro's KPI primitive pulls the chart kit (recharts, about 115 KiB gzip). The callers sit in the
// shared platform chunk every screen loads, so the strip is loaded on demand. Until then the fallback
// draws the strip's own shape (ui.md 5g.7: the skeleton of the real shape): one divided surface, the
// same grid as `KpiStrip`, each tile a title line and a value bar as `MetricKpi` draws them loading,
// so the hand-over to `KpiStripSkeleton` (tiles null) does not change shape.
const ResourceKpiStrip = lazy(() => import("./resource-kpi-strip"));

/** A KPI group that loads its drawing on demand. `tiles` null shows the primitive's own skeleton. */
export function LazyKpiStrip({
  label,
  count,
  tiles,
}: {
  label: string;
  count: number;
  tiles: readonly ResourceKpiTile[] | null;
}) {
  return (
    <Suspense fallback={<KpiStripFallback count={count} label={label} />}>
      <ResourceKpiStrip label={label} count={count} tiles={tiles} />
    </Suspense>
  );
}

/** The `KpiStrip` surface and classes without the Pro primitive (kept in step with kpi-strip.tsx). */
function KpiStripFallback({ count, label }: { count: number; label: string }) {
  return (
    <div
      aria-busy
      aria-label={label}
      className={clsx(
        "grid grid-cols-2 gap-px bg-separator lg:flex lg:gap-0 lg:divide-x lg:divide-separator lg:bg-surface",
        count % 2 === 1 && "[&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-auto",
        count === 1 && "grid-cols-1",
      )}
      role="group"
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="min-w-0 flex-1 space-y-3 bg-surface p-4">
          <Skeleton className="h-3 w-24 rounded-sm" />
          <Skeleton className="h-8 w-20 rounded-sm" />
        </div>
      ))}
    </div>
  );
}
