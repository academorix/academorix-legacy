import type { BandMix, LngLat } from "@academorix/oversight-api";
import { ListCheck, TriangleExclamation } from "@gravity-ui/icons";
import { Map, useMap } from "@heroui-pro/react/map";
import { clsx } from "clsx";
import { useEffect, type ReactNode } from "react";
// MapLibre v6 can't find its ESM worker once bundled: the build emits it as a chunk sharing the
// map's MapLibre core (vite.config.ts `maplibreWorker`) and hands the map its URL.
import mapWorkerUrl from "virtual:maplibre-worker-url";

import { useMode } from "@/lib/brand";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { MAP_ATTRIBUTION, MAP_STYLES } from "@/lib/map-config";

/*
 * OversightMap: the one map of the product, on HeroUI Pro Map (MapLibre). Lazy-load it
 * (`LazyOversightMap` in ./index) so MapLibre stays out of every page chunk until a map shows.
 *
 * It draws places, never people: an area's cluster of academies with its band mix, a branch, an
 * inspection, an emergency alert. Geography never mirrors in a right-to-left language; only the
 * controls change side.
 */

export interface MapCluster {
  id: string;
  name: string;
  at: LngLat;
  academies: number;
  bands: BandMix;
}

export interface MapEvent {
  id: string;
  at: LngLat;
  kind: "inspection" | "emergency";
  /** The accessible name and the tooltip ("Inspection today · Ace Tennis Club · 15:30"). */
  label: string;
}

export interface OversightMapProps {
  view: { centre: LngLat; zoom: number };
  clusters?: readonly MapCluster[];
  events?: readonly MapEvent[];
  selectedId?: string | null;
  onSelectCluster?: (id: string) => void;
  ariaLabel: string;
  /** Larger marks and no zoom buttons: the wall is read from a distance and has no pointer. */
  wall?: boolean;
  className?: string;
  children?: ReactNode;
}

/** Re-centres when the authority (and so the jurisdiction's view) changes. */
function FollowView({ centre, zoom }: { centre: LngLat; zoom: number }) {
  const { map, isLoaded } = useMap();
  const [lng, lat] = centre;
  useEffect(() => {
    if (map && isLoaded) map.jumpTo({ center: [lng, lat], zoom });
  }, [map, isLoaded, lng, lat, zoom]);
  return null;
}

/** The band mix as a ring around the count: cumulative stops in the locked status colours. */
function ringOf(b: BandMix): string {
  const total = Math.max(1, b.meets + b.improving + b.below + b.provisional);
  const a = (b.meets / total) * 100;
  const i = a + (b.improving / total) * 100;
  const w = i + (b.below / total) * 100;
  return `conic-gradient(var(--success) 0 ${a}%, var(--warning) 0 ${i}%, var(--danger) 0 ${w}%, var(--muted) 0)`;
}

export function OversightMap({
  view,
  clusters = [],
  events = [],
  selectedId,
  onSelectCluster,
  ariaLabel,
  wall = false,
  className,
  children,
}: OversightMapProps) {
  const { dir, t, band } = useI18n();
  const { n } = useFmt();
  const { mode } = useMode();
  const largest = Math.max(1, ...clusters.map((c) => c.academies));

  return (
    <div className={clsx("relative h-full min-h-64 w-full overflow-hidden rounded-lg", className)}>
      <Map
        aria-label={ariaLabel}
        attributionControl={false}
        center={[view.centre[0], view.centre[1]]}
        styles={MAP_STYLES}
        theme={mode}
        workerUrl={mapWorkerUrl}
        zoom={view.zoom}
      >
        <FollowView centre={view.centre} zoom={view.zoom} />
        {clusters.map((c) => {
          // Three sizes by share of the largest cluster, so a small area is still readable.
          const share = c.academies / largest;
          const size = share > 0.6 ? "l" : share > 0.25 ? "m" : "s";
          const mix = (["meets", "improving", "below", "provisional"] as const)
            .map((k) => `${band(k)} ${n(c.bands[k])}`)
            .join(", ");
          return (
            <Map.Marker
              key={c.id}
              latitude={c.at[1]}
              longitude={c.at[0]}
              onClick={() => onSelectCluster?.(c.id)}
            >
              <Map.MarkerContent>
                <span
                  aria-label={t("oversight.map.cluster", { name: c.name, count: c.academies, mix })}
                  className={clsx(
                    "grid place-items-center rounded-full shadow-md ring-2 ring-surface",
                    wall
                      ? { l: "size-24", m: "size-16", s: "size-12" }[size]
                      : { l: "size-14", m: "size-11", s: "size-9" }[size],
                    c.id === selectedId && "outline-2 outline-offset-2 outline-mark",
                  )}
                  role="img"
                  style={{ background: ringOf(c.bands) }}
                >
                  <b
                    className={clsx(
                      "grid place-items-center rounded-full bg-foreground font-bold text-background",
                      wall
                        ? {
                            l: "size-[4.5rem] text-3xl",
                            m: "size-12 text-xl",
                            s: "size-9 text-lg",
                          }[size]
                        : { l: "size-10 text-base", m: "size-8 text-sm", s: "size-6 text-xs" }[
                            size
                          ],
                    )}
                  >
                    {n(c.academies)}
                  </b>
                </span>
              </Map.MarkerContent>
              <Map.MarkerTooltip>
                <span className="font-medium">{c.name}</span>
                <br />
                {mix}
              </Map.MarkerTooltip>
            </Map.Marker>
          );
        })}
        {events.map((e) => {
          const Glyph = e.kind === "emergency" ? TriangleExclamation : ListCheck;
          return (
            <Map.Marker key={e.id} latitude={e.at[1]} longitude={e.at[0]}>
              <Map.MarkerContent>
                <span
                  aria-label={e.label}
                  className={clsx(
                    "grid place-items-center rounded-md shadow-md",
                    wall ? "size-10" : "size-6",
                    e.kind === "emergency"
                      ? "bg-danger text-danger-foreground ring-2 ring-surface"
                      : "bg-overlay text-foreground ring-[1.5px] ring-foreground",
                  )}
                  role="img"
                >
                  <Glyph aria-hidden className={wall ? "size-5" : "size-3.5"} />
                </span>
              </Map.MarkerContent>
              <Map.MarkerTooltip>{e.label}</Map.MarkerTooltip>
            </Map.Marker>
          );
        })}
        {wall ? null : (
          <Map.Controls position={dir === "rtl" ? "top-left" : "top-right"}>
            <Map.ZoomControl />
          </Map.Controls>
        )}
        {children}
      </Map>
      <p className="absolute end-2 bottom-1.5 z-10 rounded-sm bg-background/70 px-1.5 py-0.5 text-[10.5px] text-muted">
        {MAP_ATTRIBUTION}
      </p>
    </div>
  );
}
