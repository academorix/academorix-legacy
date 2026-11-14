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

/**
 * Keeps what the map shows in view: every mark when there are several (so any jurisdiction fits,
 * whatever its shape), the profile's own view otherwise. It also tells MapLibre when its box
 * changes size, which a lazy chunk inside a grid does after the first paint.
 */
function FitView({
  centre,
  zoom,
  points,
  wall,
}: {
  centre: LngLat;
  zoom: number;
  points: readonly LngLat[];
  wall: boolean;
}) {
  const { map, isLoaded } = useMap();
  const key = points.map((p) => p.join(",")).join("|");
  const [lng, lat] = centre;
  useEffect(() => {
    if (!map || !isLoaded) return;
    const fit = () => {
      map.resize();
      if (points.length < 2) {
        map.jumpTo({ center: [lng, lat], zoom });
        return;
      }
      const lngs = points.map((p) => p[0]);
      const lats = points.map((p) => p[1]);
      map.fitBounds(
        [
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        ],
        { padding: wall ? 120 : 64, maxZoom: 10, duration: 0 },
      );
    };
    fit();
    const box = map.getContainer();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` summarises `points`
  }, [map, isLoaded, key, lng, lat, zoom, wall]);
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
        <FitView
          centre={view.centre}
          points={[...clusters.map((c) => c.at), ...events.map((e) => e.at)]}
          wall={wall}
          zoom={view.zoom}
        />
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
                <span className="flex flex-col items-center gap-1">
                  <span
                    aria-label={t("oversight.map.cluster", {
                      name: c.name,
                      count: c.academies,
                      mix,
                    })}
                    className={clsx(
                      "grid place-items-center rounded-full shadow-md ring-2 ring-surface",
                      wall
                        ? { l: "size-20", m: "size-14", s: "size-11" }[size]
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
                          ? { l: "size-14 text-2xl", m: "size-10 text-lg", s: "size-8 text-lg" }[
                              size
                            ]
                          : { l: "size-10 text-base", m: "size-8 text-sm", s: "size-6 text-xs" }[
                              size
                            ],
                      )}
                    >
                      {n(c.academies)}
                    </b>
                  </span>
                  {/* The area's own name, from the authority's profile (the base map may differ). */}
                  <span
                    aria-hidden
                    className={clsx(
                      "rounded-sm bg-overlay/90 px-1.5 font-medium whitespace-nowrap text-foreground shadow-sm",
                      wall ? "text-lg" : "text-xs",
                    )}
                  >
                    {c.name}
                  </span>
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
      <p
        className={clsx(
          "absolute end-2 bottom-1.5 z-10 rounded-sm bg-background/70 px-1.5 py-0.5 text-muted",
          wall ? "text-lg" : "text-[10.5px]",
        )}
      >
        {MAP_ATTRIBUTION}
      </p>
    </div>
  );
}
