import { useT } from "@/components/i18n/i18n";
import { Skeleton } from "@heroui/react";
import { lazy, Suspense } from "react";

import type { VenueMapProps, VenuePin } from "./venue-map";

export type { VenueMapProps, VenuePin };
export { MapSurface, type MapSurfaceProps } from "./map-surface";

const VenueMapChunk = lazy(async () => ({ default: (await import("./venue-map")).VenueMap }));

/** VenueMap behind its own chunk (MapLibre is large) with a skeleton while it loads. */
export function LazyVenueMap(props: VenueMapProps) {
  const t = useT();
  return (
    <Suspense
      fallback={
        <Skeleton
          aria-label={t("console.common.loading.map")}
          className="h-full min-h-64 w-full rounded-none"
        />
      }
    >
      <VenueMapChunk {...props} />
    </Suspense>
  );
}
