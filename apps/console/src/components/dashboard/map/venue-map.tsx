import { useI18n, useT } from "@/lib/i18n";
import type { GeoPoint } from "@academorix/domain";
import { Map, useMap } from "@heroui-pro/react/map";
import { clsx } from "clsx";
import { useEffect, useMemo } from "react";
// MapLibre v6 can't find its ESM worker once bundled: the build emits it as a chunk sharing the
// map's MapLibre core (vite.config.ts `maplibreWorker`) and hands the map its URL.
import mapWorkerUrl from "virtual:maplibre-worker-url";

/*
 * VenueMap — branches and venues as pins on a HeroUI Pro Map (MapLibre). One component
 * for every console map (Schedule → Map, Structure → Branches, Facilities). Lazy-load it
 * (`LazyVenueMap` in ./index) so MapLibre stays out of every page chunk until a map shows.
 *
 * Tiles: CARTO's public Positron / Dark Matter vector styles (no key). A self-hosted or
 * keyed provider replaces MAP_STYLES; nothing else changes.
 */

export const MAP_STYLES = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
} as const;

export interface VenuePin {
  id: string;
  name: string;
  location: GeoPoint;
  /** Second line in the tooltip ("Dubai · 12 sessions"). */
  detail?: string;
  /** A count badge on the pin (sessions in range). */
  count?: number;
  /** Branch pins are larger than venue pins. */
  kind?: "branch" | "venue";
}

export interface VenueMapProps {
  pins: readonly VenuePin[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  ariaLabel?: string;
  className?: string;
}

/** Keeps every pin in view when the set changes. */
function FitPins({ pins }: { pins: readonly VenuePin[] }) {
  const { map, isLoaded } = useMap();
  const key = pins.map((p) => `${p.id}:${p.location.lat},${p.location.lng}`).join("|");
  useEffect(() => {
    if (!map || !isLoaded || pins.length === 0) return;
    if (pins.length === 1) {
      const p = pins[0]!;
      map.jumpTo({ center: [p.location.lng, p.location.lat], zoom: 13 });
      return;
    }
    const lngs = pins.map((p) => p.location.lng);
    const lats = pins.map((p) => p.location.lat);
    map.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: 64, maxZoom: 13, duration: 0 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` summarises `pins`
  }, [map, isLoaded, key]);
  return null;
}

export function VenueMap({
  pins,
  selectedId,
  onSelect,
  ariaLabel = "Map",
  className,
}: VenueMapProps) {
  const { dir } = useI18n();
  const t = useT();
  const center = useMemo<[number, number]>(() => {
    if (!pins.length) return [55.27, 25.2];
    const lng = pins.reduce((a, p) => a + p.location.lng, 0) / pins.length;
    const lat = pins.reduce((a, p) => a + p.location.lat, 0) / pins.length;
    return [lng, lat];
  }, [pins]);

  return (
    <div className={clsx("relative h-full min-h-64 w-full overflow-hidden", className)}>
      <Map
        aria-label={ariaLabel}
        center={center}
        styles={MAP_STYLES}
        workerUrl={mapWorkerUrl}
        zoom={10}
      >
        <FitPins pins={pins} />
        {pins.map((p) => {
          const selected = p.id === selectedId;
          return (
            <Map.Marker
              key={p.id}
              latitude={p.location.lat}
              longitude={p.location.lng}
              onClick={() => onSelect?.(p.id)}
            >
              <Map.MarkerContent>
                <span
                  aria-label={`${p.name}${p.count != null ? `, ${p.count} sessions` : ""}`}
                  className={clsx(
                    "flex items-center justify-center rounded-full border-2 border-surface font-semibold shadow-md transition-transform",
                    p.kind === "venue" ? "size-6 text-[10px]" : "size-8 type-caption",
                    selected
                      ? "scale-110 bg-accent text-accent-foreground ring-2 ring-accent/40"
                      : "bg-foreground text-background",
                  )}
                  data-selected={selected || undefined}
                  role="img"
                >
                  {p.count ?? p.name.charAt(0).toUpperCase()}
                </span>
              </Map.MarkerContent>
              <Map.MarkerLabel position="bottom">{p.name}</Map.MarkerLabel>
              {p.detail ? (
                <Map.MarkerTooltip>
                  <span className="font-medium">{p.name}</span>
                  <br />
                  {p.detail}
                </Map.MarkerTooltip>
              ) : null}
            </Map.Marker>
          );
        })}
        <Map.Controls position={dir === "rtl" ? "top-left" : "top-right"}>
          <Map.ZoomControl />
        </Map.Controls>
      </Map>
      {pins.length === 0 ? (
        <p className="type-small absolute inset-x-0 top-4 mx-auto w-fit rounded-surface bg-overlay px-3 py-1.5 text-muted shadow">
          {t("console.map.venueMap.noLocationsToShowYet")}
        </p>
      ) : null}
    </div>
  );
}
