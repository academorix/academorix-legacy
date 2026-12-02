import { Skeleton } from "@heroui/react";
import { lazy, Suspense } from "react";

import { useT } from "@/components/i18n/venue-i18n";

import type { Venue3DPaneProps } from "@/components/plan/venue-3d-pane";

export type { Venue3DPaneProps };

/** The 3D pane behind its own chunk: three.js loads only when 3D is opened (ADR 0058, G12). */
const Pane = lazy(() => import("./venue-3d-pane"));

export function LazyVenue3D(props: Venue3DPaneProps) {
  const t = useT();
  return (
    <Suspense
      fallback={
        <Skeleton
          aria-label={t("console.venueBench.loading3d")}
          className="h-full w-full rounded-none"
        />
      }
    >
      <Pane {...props} />
    </Suspense>
  );
}
