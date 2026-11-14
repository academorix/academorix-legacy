import { Skeleton } from "@heroui/react";
import { lazy, Suspense } from "react";

import { useT } from "@/lib/i18n";

import type { MapCluster, MapPin, MapShape, OversightMapProps } from "./oversight-map";

export type { MapCluster, MapPin, MapShape, OversightMapProps };
export { heatStrength } from "./heat-scale";

const MapChunk = lazy(async () => ({ default: (await import("./oversight-map")).OversightMap }));

/** OversightMap behind its own chunk (MapLibre is large) with a skeleton while it loads. */
export function LazyOversightMap(props: OversightMapProps) {
  const t = useT();
  return (
    <Suspense
      fallback={
        <Skeleton
          aria-label={t("oversight.map.loading")}
          className="h-full min-h-64 w-full rounded-lg"
        />
      }
    >
      <MapChunk {...props} />
    </Suspense>
  );
}
