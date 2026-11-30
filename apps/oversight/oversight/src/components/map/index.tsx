import { MapPin as MapPinIcon } from "@gravity-ui/icons";
import { Skeleton } from "@heroui/react";
import { Component, lazy, Suspense, type ReactNode } from "react";

import { EmptyState } from "@/components/kit-console/empty-state";
import { useT } from "@/components/i18n/i18n";

import type {
  MapBounds,
  MapCluster,
  MapDraw,
  MapPin,
  MapShape,
  OversightMapProps,
} from "./oversight-map";

export type { MapBounds, MapCluster, MapDraw, MapPin, MapShape, OversightMapProps };
export { heatStrength } from "./heat-scale";

const MapChunk = lazy(async () => ({ default: (await import("./oversight-map")).OversightMap }));

/**
 * A map that cannot be drawn (no WebGL, or its chunk did not arrive) shows what the screen gives
 * it instead; the lists beside a map hold the same places, so nothing is out of reach.
 */
class MapBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** What takes a map's place when it cannot be drawn and its screen gave nothing of its own. */
function MapUnavailable() {
  const t = useT();
  return (
    <div className="grid h-full min-h-64 place-items-center rounded-surface bg-surface-secondary">
      <EmptyState
        className="py-6"
        icon={<MapPinIcon aria-hidden className="size-5" />}
        title={t("oversight.map.failed.title")}
        why={t("oversight.map.failed.listed")}
      />
    </div>
  );
}

/** OversightMap behind its own chunk (MapLibre is large) with a skeleton while it loads. */
export function LazyOversightMap({
  fallback,
  ...props
}: OversightMapProps & {
  /** Shown in the map's place when it cannot be drawn (no WebGL, the chunk did not arrive). */
  fallback?: ReactNode;
}) {
  const t = useT();
  const map = (
    <Suspense
      fallback={
        <Skeleton
          aria-label={t("oversight.map.loading")}
          className={
            props.flush ? "h-full min-h-64 w-full" : "h-full min-h-64 w-full rounded-surface"
          }
        />
      }
    >
      <MapChunk {...props} />
    </Suspense>
  );
  return <MapBoundary fallback={fallback ?? <MapUnavailable />}>{map}</MapBoundary>;
}
