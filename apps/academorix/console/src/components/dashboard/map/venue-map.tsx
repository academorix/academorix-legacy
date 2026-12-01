import { useI18n, useT } from "@/components/i18n/i18n";
import type { GeoPoint } from "@academorix/domain";
import { Compass, Globe, LocationArrow, Minus, Plus, Target } from "@gravity-ui/icons";
import { useVenueImagery } from "@academorix/api/react";
import { initialOf } from "@academorix/ui/web";
import { Map, useMap } from "@heroui-pro/react/map";
import { clsx } from "clsx";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";

import { notify } from "@/components/platform";
// MapLibre v6 can't find its ESM worker once bundled: the build emits it as a chunk sharing the
// map's MapLibre core (vite.config.ts `maplibreWorker`) and hands the map its URL.
import mapWorkerUrl from "virtual:maplibre-worker-url";

import { resolveMapStyles } from "./map-style";

/*
 * VenueMap — branches and venues as pins on a HeroUI Pro Map (MapLibre). One component
 * for every console map (Schedule → Map, Structure → Branches, Facilities). Lazy-load it
 * (`LazyVenueMap` in ./index) so MapLibre stays out of every page chunk until a map shows.
 *
 * UI standard, work surface W8 and W9: the controls stack at the bottom end (zoom in, zoom out,
 * locate, fit everything, reset north while turned), and every pin is a button that arrives
 * once, glows on hover or focus, shows a ring and its label when chosen, and pulses softly when
 * it needs attention. `surface` marks a work surface (the wheel zooms); a small map inside
 * another page leaves the wheel to the page (Ctrl or Command to zoom). Reduced motion: no
 * arrival, flight or pulse.
 *
 * Tiles: our own style files when VITE_MAP_STYLE_LIGHT / VITE_MAP_STYLE_DARK name them (https only,
 * `map-style.ts`), else CARTO's public Positron / Dark Matter vector styles (no key).
 */

export const MAP_STYLES = resolveMapStyles(
  import.meta.env.VITE_MAP_STYLE_LIGHT,
  import.meta.env.VITE_MAP_STYLE_DARK,
);

export interface VenuePin {
  id: string;
  name: string;
  location: GeoPoint;
  /** Second line in the hover card ("Dubai · 12 sessions"). */
  detail?: string;
  /** A count badge on the pin (sessions in range). */
  count?: number;
  /** Branch pins are larger than venue pins. */
  kind?: "branch" | "venue";
  /** Needs attention now (a blocking clash, below standard): a soft ring pulse. */
  attention?: boolean;
}

export interface VenueMapProps {
  pins: readonly VenuePin[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** The pin the list twin is hovering: lit on the map. */
  hoveredId?: string | null;
  onHover?: (id: string | null) => void;
  /** A work surface (the wheel zooms, no card): false for a small map inside another page. */
  surface?: boolean;
  /** Write every pin's name beside it, not only the chosen one's (a map where the name is the point). */
  alwaysLabel?: boolean;
  ariaLabel?: string;
  className?: string;
}

/** At most this many pins pulse; beyond that none do (the standard's twelve). */
const MAX_PULSING = 12;

const fitTo = (
  map: NonNullable<ReturnType<typeof useMap>["map"]>,
  pins: readonly VenuePin[],
  animate: boolean,
) => {
  if (pins.length === 0) return;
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
    { padding: 64, maxZoom: 13, duration: animate ? 400 : 0 },
  );
};

/** Keeps every pin in view when the set changes. */
function FitPins({ pins }: { pins: readonly VenuePin[] }) {
  const { map, isLoaded } = useMap();
  const key = pins.map((p) => `${p.id}:${p.location.lat},${p.location.lng}`).join("|");
  useEffect(() => {
    if (!map || !isLoaded) return;
    fitTo(map, pins, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` summarises `pins`
  }, [map, isLoaded, key]);
  return null;
}

/** Choosing a pin (or a list row) flies to it; reduced motion jumps. */
function FlyToSelected({
  pins,
  selectedId,
}: {
  pins: readonly VenuePin[];
  selectedId?: string | null;
}) {
  const { map, isLoaded } = useMap();
  const reduce = useReducedMotion();
  const pin = pins.find((p) => p.id === selectedId);
  const lng = pin?.location.lng;
  const lat = pin?.location.lat;
  useEffect(() => {
    if (!map || !isLoaded || lng == null || lat == null) return;
    if (map.getBounds().contains([lng, lat])) return;
    map.easeTo({ center: [lng, lat], duration: reduce ? 0 : 500 });
  }, [map, isLoaded, lng, lat, reduce]);
  return null;
}

/** W8: one vertical stack, 40 px buttons with names and tooltips. */
function SurfaceControls({
  pins,
  satellite,
}: {
  pins: readonly VenuePin[];
  /** The satellite view switch (E2), only when the server offers the imagery. */
  satellite?: { on: boolean; toggle: () => void };
}) {
  const { map, isLoaded } = useMap();
  const t = useT();
  const reduce = useReducedMotion();
  const [turned, setTurned] = useState(false);
  useEffect(() => {
    if (!map) return;
    const sync = () => setTurned(Math.abs(map.getBearing()) > 0.5 || map.getPitch() > 0.5);
    map.on("rotate", sync);
    map.on("pitch", sync);
    return () => {
      map.off("rotate", sync);
      map.off("pitch", sync);
    };
  }, [map]);
  const duration = reduce ? 0 : 300;
  const btn = "size-10 min-w-10";
  const locate = () => {
    if (!map) return;
    const fitInstead = () => {
      fitTo(map, pins, !reduce);
      notify.info(t("console.map.controls.locateFallback"));
    };
    if (typeof navigator === "undefined" || !navigator.geolocation) return fitInstead();
    // Asked once; the position only centres this map on this device: never stored or sent.
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        map.easeTo({ center: [pos.coords.longitude, pos.coords.latitude], zoom: 13, duration }),
      fitInstead,
      { maximumAge: 60_000, timeout: 8_000 },
    );
  };
  return (
    <Map.ControlGroup orientation="vertical">
      <Map.ControlButton
        className={btn}
        isDisabled={!isLoaded}
        label={t("console.map.controls.zoomIn")}
        onPress={() => map?.zoomIn({ duration })}
      >
        <Plus aria-hidden className="size-4" />
      </Map.ControlButton>
      <Map.ControlButton
        className={btn}
        isDisabled={!isLoaded}
        label={t("console.map.controls.zoomOut")}
        onPress={() => map?.zoomOut({ duration })}
      >
        <Minus aria-hidden className="size-4" />
      </Map.ControlButton>
      <Map.ControlButton
        className={btn}
        isDisabled={!isLoaded}
        label={t("console.map.controls.locate")}
        onPress={locate}
      >
        <LocationArrow aria-hidden className="size-4" />
      </Map.ControlButton>
      <Map.ControlButton
        className={btn}
        isDisabled={!isLoaded || pins.length === 0}
        label={t("console.map.controls.fit")}
        onPress={() => map && fitTo(map, pins, !reduce)}
      >
        <Target aria-hidden className="size-4" />
      </Map.ControlButton>
      {satellite ? (
        <Map.ControlButton
          aria-pressed={satellite.on}
          className={btn}
          isDisabled={!isLoaded}
          label={t("console.map.controls.satellite")}
          onPress={satellite.toggle}
        >
          <Globe aria-hidden className="size-4" />
        </Map.ControlButton>
      ) : null}
      {turned ? (
        <Map.ControlButton
          className={btn}
          label={t("console.map.controls.resetNorth")}
          onPress={() => map?.easeTo({ bearing: 0, pitch: 0, duration })}
        >
          <Compass aria-hidden className="size-4" />
        </Map.ControlButton>
      ) : null}
    </Map.ControlGroup>
  );
}

export function VenueMap({
  pins,
  selectedId,
  onSelect,
  hoveredId,
  onHover,
  surface = false,
  alwaysLabel = false,
  ariaLabel = "Map",
  className,
}: VenueMapProps) {
  const { dir } = useI18n();
  const t = useT();
  const reduce = useReducedMotion();
  const center = useMemo<[number, number]>(() => {
    if (!pins.length) return [55.27, 25.2];
    const lng = pins.reduce((a, p) => a + p.location.lng, 0) / pins.length;
    const lat = pins.reduce((a, p) => a + p.location.lat, 0) / pins.length;
    return [lng, lat];
  }, [pins]);
  const pulsing = useMemo(() => {
    const wanting = pins.filter((p) => p.attention);
    return new Set(wanting.length <= MAX_PULSING ? wanting.map((p) => p.id) : []);
  }, [pins]);
  const anySelected = pins.some((p) => p.id === selectedId);
  // E2: the satellite base map, only where the server offers it (Academorix hosts, key set). The
  // address carries the key: it lives in this query only (gcTime 0) and is never stored.
  const imagery = useVenueImagery().data;
  const imageryUrl = imagery?.available ? imagery.styleUrl : undefined;
  const [satellite, setSatellite] = useState(false);
  const onSatellite = satellite && Boolean(imageryUrl);
  const styles = useMemo(
    () => (onSatellite && imageryUrl ? { light: imageryUrl, dark: imageryUrl } : MAP_STYLES),
    [onSatellite, imageryUrl],
  );
  // Arrival is once per load: a pin set that changes later fades in without the stagger.
  const stagger = Math.min(0.04, 0.6 / Math.max(pins.length, 1));

  return (
    <div className={clsx("relative h-full min-h-64 w-full overflow-hidden", className)}>
      <Map
        aria-label={ariaLabel}
        center={center}
        cooperativeGestures={!surface}
        locale={{
          "CooperativeGesturesHandler.WindowsHelpText": t("console.map.gestures.windows"),
          "CooperativeGesturesHandler.MacHelpText": t("console.map.gestures.mac"),
          "CooperativeGesturesHandler.MobileHelpText": t("console.map.gestures.mobile"),
        }}
        styles={styles}
        workerUrl={mapWorkerUrl}
        zoom={10}
      >
        <FitPins pins={pins} />
        <FlyToSelected pins={pins} selectedId={selectedId} />
        {pins.map((p, i) => {
          const selected = p.id === selectedId;
          const lit = selected || p.id === hoveredId;
          return (
            <Map.Marker
              key={p.id}
              latitude={p.location.lat}
              longitude={p.location.lng}
              onClick={() => onSelect?.(p.id)}
              onMouseEnter={() => onHover?.(p.id)}
              onMouseLeave={() => onHover?.(null)}
            >
              <Map.MarkerContent>
                <motion.span
                  animate={{ opacity: anySelected && !selected ? 0.7 : 1, scale: 1 }}
                  className="relative flex"
                  initial={reduce ? false : { opacity: 0, scale: 0 }}
                  transition={{ delay: reduce ? 0 : i * stagger, duration: reduce ? 0 : 0.2 }}
                >
                  {pulsing.has(p.id) ? (
                    <span
                      aria-hidden
                      className="absolute inset-0 rounded-full bg-warning/40 motion-safe:animate-ping [animation-duration:2s]"
                    />
                  ) : null}
                  <button
                    aria-label={`${p.name}${p.detail ? `, ${p.detail}` : ""}`}
                    aria-pressed={selected}
                    className={clsx(
                      "relative flex items-center justify-center border-2 border-surface font-semibold shadow-md transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                      p.kind === "venue"
                        ? "size-6 rounded-control text-[10px]"
                        : "size-8 rounded-full type-caption",
                      selected
                        ? "scale-110 bg-accent text-accent-foreground ring-2 ring-(--lit-edge)"
                        : "bg-foreground text-background",
                      !selected && lit && "ring-4 ring-accent/40",
                      !selected &&
                        "hover:ring-4 hover:ring-accent/40 focus-visible:ring-4 focus-visible:ring-accent/40",
                    )}
                    data-selected={selected || undefined}
                    type="button"
                  >
                    {p.count ?? initialOf(p.name)}
                  </button>
                </motion.span>
              </Map.MarkerContent>
              {selected || alwaysLabel ? (
                <Map.MarkerLabel position="bottom">{p.name}</Map.MarkerLabel>
              ) : null}
              <Map.MarkerTooltip>
                <span className="font-medium">{p.name}</span>
                {p.detail ? (
                  <>
                    <br />
                    {p.detail}
                  </>
                ) : null}
              </Map.MarkerTooltip>
            </Map.Marker>
          );
        })}
        <Map.Controls position={dir === "rtl" ? "bottom-left" : "bottom-right"}>
          <SurfaceControls
            pins={pins}
            satellite={
              imageryUrl ? { on: onSatellite, toggle: () => setSatellite((v) => !v) } : undefined
            }
          />
        </Map.Controls>
      </Map>
      {onSatellite && imagery?.attribution ? (
        <p className="type-caption pointer-events-none absolute bottom-1 start-2 rounded-control bg-surface/80 px-1.5 text-muted">
          {imagery.attribution}
        </p>
      ) : null}
      {pins.length === 0 ? (
        <p className="type-small absolute inset-x-0 top-4 mx-auto w-fit rounded-surface bg-overlay px-3 py-1.5 text-muted shadow">
          {t("console.map.venueMap.noLocationsToShowYet")}
        </p>
      ) : null}
    </div>
  );
}
