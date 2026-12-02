import { Skeleton } from "@heroui/react";
import { lazy, Suspense } from "react";

import { useT } from "@/components/i18n/venue-i18n";

import type { Wall3DPaneProps } from "./wall-3d-pane";

export type { Wall3DPaneProps };

/** The wall's 3D pane behind its own chunk: three.js loads only when the wall opens in 3D (ADR 0058, G12). */
const Pane = lazy(() => import("./wall-3d-pane"));

export function LazyWall3D(props: Wall3DPaneProps) {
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
