import type { Band, BandMix, LngLat } from "@academorix/oversight-api";
import { ListCheck, TriangleExclamation } from "@gravity-ui/icons";
import { Map, useMap } from "@heroui-pro/react/map";
import { clsx } from "clsx";
import type { GeoJSONSource, MapMouseEvent } from "maplibre-gl";
import { useEffect, useId, useState, type ReactNode } from "react";
// MapLibre v6 can't find its ESM worker once bundled: the build emits it as a chunk sharing the
// map's MapLibre core (vite.config.ts `maplibreWorker`) and hands the map its URL.
import mapWorkerUrl from "virtual:maplibre-worker-url";

import { BandShape } from "@/components/kit";
import { useMode } from "@/lib/brand";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { MAP_ATTRIBUTION, MAP_STYLES } from "@/lib/map-config";

import { heatStrength } from "./heat-scale";

/*
 * OversightMap: the one map of the product, on HeroUI Pro Map (MapLibre). Lazy-load it
 * (`LazyOversightMap` in ./index) so MapLibre stays out of every page chunk until a map shows.
 *
 * It draws places and aggregates, never people: a cluster of academies with its band mix, a
 * branch, a venue, an inspection, an emergency alert, a cell or an outline the server worked out.
 * Every mark arrives ready from a response; nothing here counts, suppresses or measures.
 * Geography never mirrors in a right-to-left language; only the controls change side.
 */

export interface MapCluster {
  id: string;
  name: string;
  at: LngLat;
  /** The number behind the ring: its size against the others, and its text unless `text` is given. */
  count: number;
  /** What the ring prints when it is not the whole number (a rate with its decimal). */
  text?: string;
  /**
   * The ring's accessible name, from the screen: only the screen knows what its layer counts.
   * Without one the ring is read as academies and their band mix.
   */
  label?: string;
  /** The band mix around it. Absent on a layer whose ring would say nothing. */
  bands?: BandMix;
}

export interface MapPin {
  id: string;
  at: LngLat;
  /** `branch` wears its academy's band shape; `venue` and `gap` are plain marks. */
  kind: "branch" | "venue" | "gap" | "inspection" | "emergency";
  band?: Band;
  /** The accessible name and the tooltip. */
  label: string;
  /** A number inside a gap's mark (its rank). */
  rank?: number;
  selected?: boolean;
  /** False for a mark that opens nothing: it is drawn as an image with its label, not a button. */
  pressable?: boolean;
}

export interface MapShape {
  id: string;
  /** A closed outline. */
  polygon: readonly LngLat[];
  /** The legend bin (0 lightest), or a state that is drawn without a fill colour. */
  level: number | "hidden" | "empty" | "reach";
  selected?: boolean;
}

export interface OversightMapProps {
  view: { centre: LngLat; zoom: number };
  /** Clusters by office: shown while the map is too far out to tell the areas apart. */
  wide?: readonly MapCluster[];
  /** Clusters by smallest area: shown once the map is close enough. */
  clusters?: readonly MapCluster[];
  pins?: readonly MapPin[];
  shapes?: readonly MapShape[];
  /** How many fill levels the shapes use (the legend's bins). */
  levels?: number;
  selectedId?: string | null;
  onSelect?: (kind: "cluster" | "wide" | "pin" | "shape", id: string) => void;
  ariaLabel: string;
  /** Larger marks, no zoom buttons, band counts in words: the wall has no pointer. */
  wall?: boolean;
  className?: string;
  children?: ReactNode;
}

/** Past this zoom the areas of one office can be told apart. */
const AREA_ZOOM = 8.2;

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
  onZoom,
}: {
  centre: LngLat;
  zoom: number;
  points: readonly LngLat[];
  wall: boolean;
  onZoom: (zoom: number) => void;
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
        {
          // On the wall the words panel sits over the top of the map: leave it room.
          padding: wall ? { top: 260, bottom: 120, left: 140, right: 140 } : 72,
          maxZoom: 10,
          duration: 0,
        },
      );
    };
    fit();
    const report = () => onZoom(map.getZoom());
    report();
    map.on("zoomend", report);
    const observer = new ResizeObserver(fit);
    observer.observe(map.getContainer());
    return () => {
      map.off("zoomend", report);
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` summarises `points`
  }, [map, isLoaded, key, lng, lat, zoom, wall]);
  return null;
}

/**
 * Red, green and blue of each token's resolved value, so a colour is worked out once per theme.
 * (`Map` in this file is the map component, so the collection is named in full.)
 */
const RESOLVED = new globalThis.Map<string, readonly [number, number, number] | null>();

/**
 * A theme token as red, green and blue. The tokens are `oklch()`, which the map's renderer does
 * not read, so the browser resolves each one on a one-pixel canvas. The answer is kept by token
 * and by the value the token has now: the other theme gives another value, so another entry.
 */
function resolveToken(token: string): readonly [number, number, number] | null {
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  if (!value) return null;
  const key = `${token}=${value}`;
  if (!RESOLVED.has(key)) {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      RESOLVED.set(key, [r!, g!, b!]);
    } else RESOLVED.set(key, null);
  }
  return RESOLVED.get(key) ?? null;
}

/** A theme token as a colour MapLibre can paint; a token that is not set falls back to `--muted`. */
function tokenColour(token: string, alpha: number): string {
  const rgb = resolveToken(token) ?? resolveToken("--muted");
  // No token can be resolved at all (no 2D canvas): draw nothing rather than an invented colour.
  return rgb ? `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})` : "transparent";
}

/** The fill of each level: one data colour, stronger with the level. Data colours are not a brand's. */
function shapePaint(level: MapShape["level"], levels: number) {
  if (level === "hidden")
    return { fill: tokenColour("--muted", 0.22), line: tokenColour("--muted", 0.9), dashed: true };
  if (level === "empty")
    return { fill: tokenColour("--muted", 0), line: tokenColour("--muted", 0.7), dashed: true };
  if (level === "reach")
    return {
      fill: tokenColour("--brand-mark", 0.14),
      line: tokenColour("--brand-mark", 0.5),
      dashed: false,
    };
  return {
    fill: tokenColour("--brand-mark", heatStrength(level, levels)),
    line: tokenColour("--foreground", 0.35),
    dashed: false,
  };
}

/** Cells and outlines as one MapLibre source with a fill and two line layers. */
function Shapes({
  shapes,
  levels,
  onSelect,
}: {
  shapes: readonly MapShape[];
  levels: number;
  onSelect?: (id: string) => void;
}) {
  const { map, isLoaded } = useMap();
  const { mode } = useMode();
  const id = `oversight-shapes-${useId().replace(/:/g, "")}`;

  useEffect(() => {
    if (!map || !isLoaded) return;
    // One paint per level, not per shape: a grid has many cells and few levels.
    const paints = new globalThis.Map<MapShape["level"], ReturnType<typeof shapePaint>>();
    const paintOf = (level: MapShape["level"]) => {
      if (!paints.has(level)) paints.set(level, shapePaint(level, levels));
      return paints.get(level)!;
    };
    const selectedLine = tokenColour("--foreground", 1);
    const data: GeoJSON.FeatureCollection<GeoJSON.Polygon> = {
      type: "FeatureCollection",
      features: shapes.map((s) => {
        const paint = paintOf(s.level);
        return {
          type: "Feature",
          properties: {
            id: s.id,
            fill: paint.fill,
            line: s.selected ? selectedLine : paint.line,
            width: s.selected ? 3 : 1,
            dashed: paint.dashed && !s.selected,
          },
          geometry: { type: "Polygon", coordinates: [s.polygon.map((p) => [p[0], p[1]])] },
        };
      }),
    };
    const source = map.getSource(id) as GeoJSONSource | undefined;
    if (source) source.setData(data);
    else {
      map.addSource(id, { type: "geojson", data });
      map.addLayer({
        id: `${id}-fill`,
        type: "fill",
        source: id,
        paint: { "fill-color": ["get", "fill"] },
      });
      map.addLayer({
        id: `${id}-line`,
        type: "line",
        source: id,
        filter: ["!", ["get", "dashed"]],
        paint: { "line-color": ["get", "line"], "line-width": ["get", "width"] },
      });
      map.addLayer({
        id: `${id}-dash`,
        type: "line",
        source: id,
        filter: ["get", "dashed"],
        paint: { "line-color": ["get", "line"], "line-width": 1.5, "line-dasharray": [2, 2] },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `mode` is not read here, but the tokens resolve to other colours in the other theme, so the shapes are painted again when it changes
  }, [map, isLoaded, id, shapes, levels, mode]);

  useEffect(() => {
    if (!map || !isLoaded || !onSelect) return;
    const layer = `${id}-fill`;
    const press = (e: MapMouseEvent & { features?: GeoJSON.Feature[] }) => {
      const hit = e.features?.[0]?.properties?.id;
      if (typeof hit === "string") onSelect(hit);
    };
    const hand = () => (map.getCanvas().style.cursor = "pointer");
    const arrow = () => (map.getCanvas().style.cursor = "");
    map.on("click", layer, press);
    map.on("mouseenter", layer, hand);
    map.on("mouseleave", layer, arrow);
    return () => {
      map.off("click", layer, press);
      map.off("mouseenter", layer, hand);
      map.off("mouseleave", layer, arrow);
    };
  }, [map, isLoaded, id, onSelect]);

  useEffect(
    () => () => {
      if (!map || !map.getStyle()) return;
      for (const layer of [`${id}-fill`, `${id}-line`, `${id}-dash`])
        if (map.getLayer(layer)) map.removeLayer(layer);
      if (map.getSource(id)) map.removeSource(id);
    },
    [map, id],
  );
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

const BANDS = ["meets", "improving", "below", "provisional"] as const;

function Cluster({
  c,
  largest,
  wall,
  selected,
  onPress,
}: {
  c: MapCluster;
  largest: number;
  wall: boolean;
  selected: boolean;
  onPress?: () => void;
}) {
  const { t, band } = useI18n();
  const { n } = useFmt();
  // Three sizes by share of the largest cluster, so a small area is still readable.
  const share = c.count / largest;
  const size = share > 0.6 ? "l" : share > 0.25 ? "m" : "s";
  const mix = c.bands ? BANDS.map((k) => `${band(k)} ${n(c.bands![k])}`).join(", ") : "";
  const ring = (
    <span
      className={clsx(
        "grid place-items-center rounded-full shadow-md ring-2 ring-surface",
        // A height and a least width: a whole number sits in a circle, a rate widens it to a pill.
        wall
          ? { l: "h-20 min-w-20", m: "h-16 min-w-16", s: "h-12 min-w-12" }[size]
          : { l: "h-14 min-w-14", m: "h-11 min-w-11", s: "h-9 min-w-9" }[size],
        c.text && "px-1.5",
        !c.bands && "bg-muted",
        selected && "outline-2 outline-offset-2 outline-mark",
      )}
      style={c.bands ? { background: ringOf(c.bands) } : undefined}
    >
      <b
        className={clsx(
          "grid place-items-center rounded-full bg-foreground font-bold text-background",
          wall
            ? {
                l: "h-14 min-w-14 text-2xl",
                m: "h-11 min-w-11 text-xl",
                s: "h-9 min-w-9 text-lg",
              }[size]
            : { l: "h-10 min-w-10 text-base", m: "h-8 min-w-8 text-sm", s: "h-6 min-w-6 text-xs" }[
                size
              ],
          c.text && "px-1.5",
        )}
        dir="ltr"
      >
        {c.text ?? n(c.count)}
      </b>
    </span>
  );
  const name = (
    <span
      className={clsx(
        "rounded-sm bg-overlay/90 px-1.5 font-medium whitespace-nowrap text-foreground shadow-sm",
        wall ? "text-lg" : "text-xs",
      )}
    >
      {c.name}
    </span>
  );
  const label = c.label ?? t("oversight.map.cluster", { name: c.name, count: c.count, mix });
  return (
    <span className="flex items-center gap-2">
      {onPress ? (
        <button
          aria-haspopup="dialog"
          aria-label={label}
          className="flex flex-col items-center gap-1 rounded-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus"
          type="button"
          onClick={onPress}
        >
          {ring}
          {name}
        </button>
      ) : (
        <span aria-label={label} className="flex flex-col items-center gap-1" role="img">
          {ring}
          {name}
        </span>
      )}
    </span>
  );
}

function Pin({ pin, wall, onPress }: { pin: MapPin; wall: boolean; onPress?: () => void }) {
  const { n } = useFmt();
  const box = wall ? "size-10" : pin.kind === "venue" ? "size-3.5" : "size-6";
  const mark =
    pin.kind === "emergency" ? (
      <span
        className={clsx(
          "grid place-items-center rounded-md bg-danger text-danger-foreground shadow-md ring-2 ring-surface",
          box,
        )}
      >
        <TriangleExclamation aria-hidden className={wall ? "size-5" : "size-3.5"} />
      </span>
    ) : pin.kind === "inspection" ? (
      <span
        className={clsx(
          "grid place-items-center rounded-md bg-overlay text-foreground shadow-md ring-[1.5px] ring-foreground",
          box,
        )}
      >
        <ListCheck aria-hidden className={wall ? "size-5" : "size-3.5"} />
      </span>
    ) : pin.kind === "venue" ? (
      <span className={clsx("block rounded-full bg-foreground ring-2 ring-surface", box)} />
    ) : pin.kind === "gap" ? (
      <span
        className={clsx(
          "grid place-items-center rounded-md border-2 border-dashed border-foreground bg-overlay text-xs font-bold text-foreground shadow-md",
          box,
          pin.selected && "outline-2 outline-offset-2 outline-mark",
        )}
      >
        {pin.rank !== undefined ? n(pin.rank) : null}
      </span>
    ) : (
      <span
        className={clsx(
          "grid place-items-center rounded-full bg-overlay shadow-md ring-[1.5px] ring-foreground",
          box,
        )}
      >
        <BandShape
          band={
            pin.band === "meets" || pin.band === "improving" || pin.band === "below"
              ? pin.band
              : "provisional"
          }
        />
      </span>
    );
  return onPress ? (
    <button
      aria-haspopup="dialog"
      aria-label={pin.label}
      className="rounded-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus"
      type="button"
      onClick={onPress}
    >
      {mark}
    </button>
  ) : (
    <span aria-label={pin.label} role="img">
      {mark}
    </span>
  );
}

export function OversightMap({
  view,
  wide = [],
  clusters = [],
  pins = [],
  shapes = [],
  levels = 5,
  selectedId,
  onSelect,
  ariaLabel,
  wall = false,
  className,
  children,
}: OversightMapProps) {
  const { dir, band } = useI18n();
  const { n } = useFmt();
  const { mode } = useMode();
  const [zoom, setZoom] = useState(view.zoom);
  // Too far out to tell an office's areas apart: one ring per office. The wall never zooms.
  const grouped = wide.length > 0 && (wall || zoom < AREA_ZOOM);
  const shown = grouped ? wide : clusters;
  const largest = Math.max(1, ...shown.map((c) => c.count));
  // Branch pins would sit under the rings while the map is far out.
  const shownPins = pins.filter(
    (p) => p.kind !== "branch" || shown.length === 0 || zoom >= AREA_ZOOM,
  );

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
          points={[
            ...clusters.map((c) => c.at),
            ...wide.map((c) => c.at),
            ...pins.map((p) => p.at),
            ...shapes.flatMap((s) => (s.level === "reach" ? [] : [s.polygon[0]!, s.polygon[3]!])),
          ]}
          wall={wall}
          zoom={view.zoom}
          onZoom={setZoom}
        />
        {shapes.length ? (
          <Shapes
            levels={levels}
            shapes={shapes}
            onSelect={onSelect ? (id) => onSelect("shape", id) : undefined}
          />
        ) : null}
        {shown.map((c) => (
          <Map.Marker key={`${grouped ? "w" : "a"}-${c.id}`} latitude={c.at[1]} longitude={c.at[0]}>
            <Map.MarkerContent>
              <Cluster
                c={c}
                largest={largest}
                selected={c.id === selectedId}
                wall={wall}
                onPress={
                  onSelect && !wall ? () => onSelect(grouped ? "wide" : "cluster", c.id) : undefined
                }
              />
            </Map.MarkerContent>
          </Map.Marker>
        ))}
        {shownPins.map((p) => (
          <Map.Marker key={p.id} latitude={p.at[1]} longitude={p.at[0]}>
            <Map.MarkerContent>
              <Pin
                pin={p}
                wall={wall}
                onPress={
                  onSelect && !wall && p.pressable !== false
                    ? () => onSelect("pin", p.id)
                    : undefined
                }
              />
            </Map.MarkerContent>
            <Map.MarkerTooltip>{p.label}</Map.MarkerTooltip>
          </Map.Marker>
        ))}
        {wall ? null : (
          <Map.Controls position={dir === "rtl" ? "top-left" : "top-right"}>
            <Map.ZoomControl />
          </Map.Controls>
        )}
        {children}
      </Map>
      {/* Where nobody can point at a ring, each group's band mix is printed in words. */}
      {wall && grouped ? (
        <ul className="absolute start-3 top-3 z-10 space-y-2 rounded-md bg-overlay/90 p-3 text-lg leading-snug shadow-md">
          {wide.map((c) => (
            <li key={c.id}>
              <p className="font-semibold">
                {c.name} · {n(c.count)}
              </p>
              {c.bands ? (
                <p className="flex flex-wrap gap-x-4 text-muted">
                  {BANDS.filter((k) => c.bands![k] > 0).map((k) => (
                    <span key={k} className="flex items-center gap-1.5 whitespace-nowrap">
                      <BandShape band={k} />
                      {n(c.bands![k])} {band(k)}
                    </span>
                  ))}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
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
