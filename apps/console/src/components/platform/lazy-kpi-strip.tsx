import { Skeleton } from "@heroui/react";
import { lazy, Suspense } from "react";

import type { ResourceKpiTile } from "./resource-kpi-strip";

// HeroUI Pro's KPI primitive pulls the chart kit (recharts, about 115 KiB gzip). The callers sit in the
// shared platform chunk every screen loads, so the strip is loaded on demand, with plain skeleton tiles
// until then (the same loading state as ui.tsx's KpiSkeleton).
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
    <Suspense fallback={<PlainKpiTiles count={count} />}>
      <ResourceKpiStrip label={label} count={count} tiles={tiles} />
    </Suspense>
  );
}

function PlainKpiTiles({ count }: { count: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="space-y-3 rounded-2xl bg-surface p-4">
          <Skeleton className="h-3 w-24 rounded-sm" />
          <Skeleton className="h-7 w-20 rounded-sm" />
        </div>
      ))}
    </div>
  );
}
