import { Skeleton } from "@heroui/react";
import { lazy, Suspense } from "react";

import { useT } from "@/components/i18n/venue-i18n";

import type { Live3DPaneProps } from "./live-3d-pane";

export type { Live3DPaneProps };

/** The live 3D pane behind its own chunk: three.js loads only when 3D is opened (ADR 0058, G12). */
const Pane = lazy(() => import("./live-3d-pane"));

export function LazyLive3D(props: Live3DPaneProps) {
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
