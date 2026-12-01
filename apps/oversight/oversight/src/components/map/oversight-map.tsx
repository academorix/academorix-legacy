import type { Band, BandMix, LicenceStatus, LngLat } from "@academorix/oversight-api";
import { ListCheck, MapPin as PlaceIcon, TriangleExclamation } from "@gravity-ui/icons";
import { Map, useMap } from "@heroui-pro/react/map";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent } from "maplibre-gl";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
// MapLibre v6 can't find its ESM worker once bundled: the build emits it as a chunk sharing the
// map's MapLibre core (vite.config.ts `maplibreWorker`) and hands the map its URL.
import mapWorkerUrl from "virtual:maplibre-worker-url";

import { BandShape, LicenceMark } from "@/components/kit/kit";
import { useLit, useMarkHover } from "@/components/work-surface/hover";
import { MapScale, SurfaceMapControls } from "@/components/work-surface/map-controls";
import { useMode } from "@/components/brand/brand";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { AREA_ZOOM, MAP_ATTRIBUTION, MAP_STYLES } from "@/functions/map-config.function";
import { flightMs, motionMs, prefersReducedMotion } from "@/functions/motion.function";
import {
  MAX_PULSING,
  arrivalDelay,
  markKeyOfPin,
  pulsingIds,
  ARRIVE_TOTAL_MS,
} from "@/functions/work-surface.function";

import { heatStrength } from "./heat-scale";

/*
 * OversightMap: the one map of the product, on HeroUI Pro Map (MapLibre). Lazy-load it
 * (`LazyOversightMap` in ./index) so MapLibre stays out of every page chunk until a map shows.
 *
 * It draws places and aggregates, never people: a cluster of academies with its band mix, a
 * branch, a venue, an office, an inspection, an emergency alert, a cell or an outline the server
 * worked out. Every mark arrives ready from a response; nothing here counts, suppresses or
 * measures. Geography never mirrors in a right-to-left language; only the controls change side.
 */

export interface MapCluster {
  id: string;
  name: string;
  at: LngLat;
  /** The number behind the ring: its size against the others, and its text unless `text` is given. */
  count: number;
  /** What the ring prints when it is not the whole number (a rate with its decimal, a band). */
  text?: string;
  /**
   * The ring's accessible name, from the screen: only the screen knows what its layer counts.
   * Without one the ring is read as academies and their band mix.
   */
  label?: string;
  /** The band mix around it. Absent on a layer whose ring would say nothing. */
  bands?: BandMix;
  /** Short lines under the name: what the marker layers add to this group ("12 open findings"). */
  notes?: readonly string[];
  /** Something in it needs attention now (below standard): its ring pulses, within the cap. */
  attention?: boolean;
}

export interface MapPin {
  id: string;
  at: LngLat;
  /**
   * `branch` wears its academy's band shape (or its licence's mark); `venue`, `gap` and `office`
   * are plain marks; `label` is a place's name on the map.
   */
  kind: "branch" | "venue" | "gap" | "inspection" | "emergency" | "office" | "label";
  band?: Band;
  /** A branch drawn by its licence's state instead of its band. */
  licence?: LicenceStatus;
  /** The accessible name and the tooltip. */
  label: string;
  /** The words of a `label` or an `office` mark. */
  text?: string;
  /** A number inside a gap's mark (its rank) or an inspection's (its place in a day's route). */
  rank?: number;
  /** A gap that is ticked into the authority's choice: drawn filled. (Not the map's selection.) */
  selected?: boolean;
  /** False for a mark that opens nothing: it is drawn as an image with its label, not a button. */
  pressable?: boolean;
  /** The id of the ring that already names this place: while that ring shows, the mark does not. */
  namedBy?: string;
  /** A small card shown while the mark is pointed at or has the keyboard focus. */
  card?: ReactNode;
  /** The words shown beside the mark while it is selected (an academy's name). */
  name?: string;
  /** Needs attention now (below standard, an open alert): a soft ring pulse, within the cap. */
  attention?: boolean;
  /** Which attention pulses first when more than twelve are in view: lower is more urgent. */
  priority?: number;
}

export interface MapShape {
  id: string;
  /** A closed outline. */
  polygon: readonly LngLat[];
  /** The legend bin (0 lightest), or a state that is drawn without a fill colour. */
  level: number | "hidden" | "empty" | "reach";
  selected?: boolean;
}

/** West, south, east, north. */
export type MapBounds = readonly [number, number, number, number];

/**
 * Drawing a free line on the map (the coverage layer's "Draw an area"). While `active`, a press
 * and drag anywhere on the map draws a line (the map does not pan); letting go closes it and
 * hands it to `onDrawn`. Escape stops. `shape` is the finished line, kept on the map until the
 * screen clears it. It is drawn with a pointer: the screen has a list to tick places in for
 * anyone who cannot.
 */
export interface MapDraw {
  active: boolean;
  shape: readonly LngLat[] | null;
  onDrawn: (polygon: readonly LngLat[]) => void;
  onCancel: () => void;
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
  /**
   * The mark key of what is chosen (`markKey` in `lib/work-surface.ts`): its ring is solid, its
   * name shows and the other marks dim a little.
   */
  selectedKey?: string | null;
  onSelect?: (kind: "cluster" | "wide" | "pin" | "shape", id: string) => void;
  ariaLabel: string;
  /** Larger marks, no zoom buttons, band counts in words: the wall has no pointer. */
  wall?: boolean;
  /**
   * A working map keeps where the person put it: the marks are fitted when this changes (a new
   * office in view), not each time a layer adds or removes a mark. Without it every change of
   * the marks fits them again.
   */
  fitKey?: string;
  /** Room kept free round the fitted marks, for panels that float over the map. */
  padding?: { top: number; bottom: number; start: number; end: number };
  /** Where to fly to; a new `key` flies again. */
  focus?: { key: string; at: LngLat; zoom?: number } | null;
  /** What the map shows after each move, for a list that follows it. */
  onBounds?: (bounds: MapBounds) => void;
  /**
   * A work surface (UI standard W8): the wheel zooms with no modifier. Without it the map sits
   * inside a page and needs Ctrl or Command with the wheel (two fingers on touch), so it never
   * steals the page's scroll.
   */
  surface?: boolean;
  /** Everything in the person's reach, for "fit everything in my reach" and a refused locate. */
  reachPoints?: readonly LngLat[];
  /** The one-line legend at the bottom start corner (W8). */
  legend?: ReactNode;
  /** The point of the chosen mark: kept in view when the box around the map is resized. */
  keepInView?: LngLat | null;
  /** A line the person draws by hand, and the area it leaves behind. */
  draw?: MapDraw;
  /** No rounded corners: the map fills its region edge to edge. */
  flush?: boolean;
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
  fitKey,
  padding,
  focus,
  hold,
  onZoom,
  onBounds,
}: {
  centre: LngLat;
  zoom: number;
  points: readonly LngLat[];
  wall: boolean;
  /**
   * A work surface: when its box changes size (a panel opens or closes) the map only tells
   * MapLibre, which keeps the same point at the centre; it is fitted again only for a new `fitKey`.
   */
  hold?: boolean;
  fitKey?: string;
  padding?: { top: number; bottom: number; left: number; right: number };
  focus?: OversightMapProps["focus"];
  onZoom: (zoom: number) => void;
  onBounds?: (bounds: MapBounds) => void;
}) {
  const { map, isLoaded } = useMap();
  const key = points.map((p) => p.join(",")).join("|");
  const [lng, lat] = centre;
  // The newest marks and room, read when a fit is due: they do not ask for one themselves.
  const latest = useRef({ points, padding, onBounds });
  latest.current = { points, padding, onBounds };
  const fitOn = fitKey ?? key;
  // With a fit key the first marks may arrive after the map: fit once they are there.
  const hasPoints = points.length > 1;
  // True once the person moved the map themselves: from then on it keeps its place.
  const moved = useRef(false);
  useEffect(() => {
    if (!map || !isLoaded) return;
    moved.current = false;
    let fitting = false;
    const fit = () => {
      fitting = true;
      try {
        place();
      } finally {
        fitting = false;
      }
    };
    const place = () => {
      map.resize();
      const { points: now, padding: room } = latest.current;
      if (now.length < 2) {
        map.jumpTo({ center: [lng, lat], zoom });
        return;
      }
      const lngs = now.map((p) => p[0]);
      const lats = now.map((p) => p[1]);
      const box = map.getContainer().getBoundingClientRect();
      // Room for floating panels only while the map is wide and tall enough to keep a middle.
      const roomy =
        room &&
        box.width - room.left - room.right > 240 &&
        box.height - room.top - room.bottom > 200;
      map.fitBounds(
        [
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        ],
        {
          // The wall's words sit beside the map (components/map/office-key.tsx): the marks only
          // need room for their rings and names.
          padding: wall
            ? { top: 100, bottom: 100, left: 140, right: 140 }
            : roomy
              ? room
              : room
                ? 48
                : 72,
          maxZoom: 10,
          duration: 0,
        },
      );
    };
    fit();
    const report = () => onZoom(map.getZoom());
    report();
    map.on("zoomend", report);
    const byPerson = () => {
      if (!fitting) moved.current = true;
    };
    map.on("movestart", byPerson);
    // A working map keeps where the person put it when its box changes (a panel beside it
    // opens): it only tells MapLibre the new size. Until they move it, the marks are fitted
    // again, so the first view is right whenever the box settles.
    const observer = new ResizeObserver(() =>
      !hold && (fitKey === undefined || !moved.current) ? fit() : map.resize(),
    );
    observer.observe(map.getContainer());
    return () => {
      map.off("zoomend", report);
      map.off("movestart", byPerson);
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `fitOn` stands for the marks
  }, [map, isLoaded, fitOn, hasPoints, lng, lat, zoom, wall]);

  useEffect(() => {
    if (!map || !isLoaded) return;
    const report = () => {
      const b = map.getBounds();
      latest.current.onBounds?.([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
    };
    report();
    map.on("moveend", report);
    return () => {
      map.off("moveend", report);
    };
  }, [map, isLoaded]);

  const focusKey = focus?.key;
  useEffect(() => {
    if (!map || !isLoaded || !focus) return;
    const target = {
      center: [focus.at[0], focus.at[1]] as [number, number],
      zoom: Math.max(map.getZoom(), focus.zoom ?? 11),
    };
    // On a phone the bottom sheet covers the lower half once something is chosen: fly so the
    // place lands in the part of the map that stays in view.
    const sheet = map.getContainer().closest("[data-slot=surface]")?.querySelector(".bottom-sheet");
    const flyPadding = {
      top: 0,
      left: 0,
      right: 0,
      bottom: sheet ? Math.round(map.getContainer().clientHeight * 0.5) : 0,
    };
    if (prefersReducedMotion()) map.jumpTo({ ...target, padding: flyPadding });
    else map.flyTo({ ...target, padding: flyPadding, duration: motionMs("sweep") });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new key is a new request
  }, [map, isLoaded, focusKey]);
  return null;
}

/** Fits `points` into the map's box with `padding` px round them. */
function fitPoints(
  map: MapLibreMap,
  points: readonly LngLat[],
  view: { centre: LngLat; zoom: number },
) {
  if (points.length < 2) {
    map.flyTo({
      center: [view.centre[0], view.centre[1]],
      zoom: view.zoom,
      duration: flightMs("sweep"),
    });
    return;
  }
  const lngs = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  map.fitBounds(
    [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ],
    { padding: 72, maxZoom: 10, duration: flightMs("sweep") },
  );
}

/**
 * Keeps the chosen mark in view when the map's box changes size (UI standard W5): after a
 * panel has opened or closed, a mark that fell outside is brought back with a short move.
 */
function KeepInView({ at }: { at: LngLat | null | undefined }) {
  const { map, isLoaded } = useMap();
  const lng = at?.[0];
  const lat = at?.[1];
  useEffect(() => {
    if (!map || !isLoaded || lng === undefined || lat === undefined) return;
    let timer = 0;
    const check = () => {
      window.clearTimeout(timer);
      // Wait for the panel to settle, so the check does not chase its animation.
      timer = window.setTimeout(
        () => {
          const p = map.project([lng, lat]);
          const box = map.getContainer();
          const margin = 48;
          const inside =
            p.x >= margin &&
            p.x <= box.clientWidth - margin &&
            p.y >= margin &&
            p.y <= box.clientHeight - margin;
          if (!inside) map.easeTo({ center: [lng, lat], duration: flightMs("snap") });
        },
        motionMs("snap") + 60,
      );
    };
    map.on("resize", check);
    return () => {
      window.clearTimeout(timer);
      map.off("resize", check);
    };
  }, [map, isLoaded, lng, lat]);
  return null;
}

/** Tells the map component when MapLibre has its style and the marks may arrive. */
function LoadedProbe({ onLoaded }: { onLoaded: () => void }) {
  const { isLoaded } = useMap();
  useEffect(() => {
    if (isLoaded) onLoaded();
  }, [isLoaded, onLoaded]);
  return null;
}

/** What the marks read: what is chosen, what pulses, and where the arrival has got to. */
interface MarksState {
  selectedKey: string | null;
  pulsing: ReadonlySet<string>;
  phase: "wait" | "arriving" | "live";
  delays: ReadonlyMap<string, number>;
  /** A work surface: a press chooses the mark at once, on touch too (the details are in the aside). */
  direct: boolean;
}
const MarksContext = createContext<MarksState>({
  direct: false,
  selectedKey: null,
  pulsing: new Set(),
  phase: "live",
  delays: new globalThis.Map(),
});

/**
 * The attributes a mark carries for the stylesheet (`.oversight-map [data-mark]` in styles.css):
 * its key, whether it is lit, chosen, pulsing, hidden, and how it arrives. Pins arrive once per
 * load, scaled in and staggered over 600 ms in all; a mark that appears later (a filter adds
 * it) comes in on its own at the short token time; a mark that is only revealed (a zoom splits
 * a ring) is not added again, its visibility animates.
 */
function useMarkState(id: string, key: string, hidden: boolean) {
  const ctx = useContext(MarksContext);
  const lit = useLit(key);
  const [mountedLive] = useState(ctx.phase === "live");
  const delay = ctx.delays.get(id);
  const arrive =
    ctx.phase === "wait"
      ? "wait"
      : ctx.phase === "arriving" && delay !== undefined
        ? "go"
        : mountedLive && ctx.phase === "live"
          ? "appear"
          : undefined;
  return {
    "data-mark-key": key,
    "data-lit": lit || undefined,
    "data-selected": ctx.selectedKey === key || undefined,
    "data-pulse": ctx.pulsing.has(id) || undefined,
    "data-hidden": hidden || undefined,
    "data-arrive": arrive,
    inert: hidden || undefined,
    style: { "--arrive-delay": `${delay ?? 0}ms` } as CSSProperties,
  };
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
    const data: FeatureCollection<Polygon> = {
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
    const press = (e: MapMouseEvent & { features?: Feature[] }) => {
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
/** The most points a drawn line keeps: a long stroke is thinned to this many. */
const DRAW_POINTS = 120;
/** Pixels the pointer must move before the line takes another point. */
const DRAW_STEP = 4;

/** A stroke thinned to `DRAW_POINTS` at most, and closed. */
function closeStroke(points: readonly LngLat[]): LngLat[] {
  const step = Math.max(1, Math.ceil(points.length / DRAW_POINTS));
  const kept = points.filter((_, i) => i % step === 0);
  return [...kept, kept[0]!];
}

/**
 * The line being drawn (dashed) and the area it leaves (filled and outlined) as one MapLibre
 * source, and the pointer capture over the map while a line is being drawn.
 */
function DrawLayer({ draw }: { draw: MapDraw }) {
  const { map, isLoaded } = useMap();
  const { mode } = useMode();
  const id = `oversight-draw-${useId().replace(/:/g, "")}`;
  const pad = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState<readonly LngLat[]>([]);
  const latest = useRef(draw);
  useEffect(() => {
    latest.current = draw;
  }, [draw]);
  const { active, shape } = draw;

  useEffect(() => {
    if (!map || !isLoaded) return;
    const line = tokenColour("--foreground", 1);
    const features: Feature[] = [];
    if (shape && shape.length > 2)
      features.push({
        type: "Feature",
        properties: { kind: "area", fill: tokenColour("--brand-mark", 0.18), line },
        geometry: { type: "Polygon", coordinates: [shape.map((p) => [p[0], p[1]])] },
      });
    if (path.length > 1)
      features.push({
        type: "Feature",
        properties: { kind: "line", fill: "transparent", line },
        geometry: { type: "LineString", coordinates: path.map((p) => [p[0], p[1]]) },
      });
    const data: FeatureCollection = { type: "FeatureCollection", features };
    const source = map.getSource(id) as GeoJSONSource | undefined;
    if (source) source.setData(data);
    else {
      map.addSource(id, { type: "geojson", data });
      map.addLayer({
        id: `${id}-fill`,
        type: "fill",
        source: id,
        filter: ["==", ["get", "kind"], "area"],
        paint: { "fill-color": ["get", "fill"] },
      });
      map.addLayer({
        id: `${id}-area`,
        type: "line",
        source: id,
        filter: ["==", ["get", "kind"], "area"],
        paint: { "line-color": ["get", "line"], "line-width": 2.5 },
      });
      map.addLayer({
        id: `${id}-line`,
        type: "line",
        source: id,
        filter: ["==", ["get", "kind"], "line"],
        paint: { "line-color": ["get", "line"], "line-width": 2.5, "line-dasharray": [2, 2] },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `mode` is not read here, but the tokens resolve to other colours in the other theme, so the line is painted again when it changes
  }, [map, isLoaded, id, shape, path, mode]);

  useEffect(() => {
    const el = pad.current;
    if (!map || !isLoaded || !el || !active) return;
    map.dragPan.disable();
    map.doubleClickZoom.disable();
    let points: LngLat[] = [];
    let last: readonly [number, number] | null = null;
    const at = (e: PointerEvent): LngLat => {
      const box = el.getBoundingClientRect();
      const p = map.unproject([e.clientX - box.left, e.clientY - box.top]);
      return [p.lng, p.lat];
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      last = [e.clientX, e.clientY];
      points = [at(e)];
      setPath(points);
    };
    const move = (e: PointerEvent) => {
      if (!last || Math.hypot(e.clientX - last[0], e.clientY - last[1]) < DRAW_STEP) return;
      last = [e.clientX, e.clientY];
      points = [...points, at(e)];
      setPath(points);
    };
    const up = (e: PointerEvent) => {
      if (!last) return;
      last = null;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      const done = points;
      points = [];
      setPath([]);
      // A tap or a very short stroke draws nothing.
      if (done.length >= 4) latest.current.onDrawn(closeStroke(done));
    };
    const stop = () => {
      last = null;
      points = [];
      setPath([]);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      stop();
      latest.current.onCancel();
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", key);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", key);
      map.dragPan.enable();
      map.doubleClickZoom.enable();
      setPath([]);
    };
  }, [map, isLoaded, active]);

  useEffect(
    () => () => {
      if (!map || !map.getStyle()) return;
      for (const layer of [`${id}-fill`, `${id}-area`, `${id}-line`])
        if (map.getLayer(layer)) map.removeLayer(layer);
      if (map.getSource(id)) map.removeSource(id);
    },
    [map, id],
  );

  // The capture sits over the marks while a line is drawn, so a press that starts on one draws.
  return active ? (
    <div ref={pad} aria-hidden className="absolute inset-0 z-20 cursor-crosshair touch-none" />
  ) : null;
}

function ringOf(b: BandMix): string {
  const total = Math.max(1, b.meets + b.improving + b.below + b.provisional);
  const a = (b.meets / total) * 100;
  const i = a + (b.improving / total) * 100;
  const w = i + (b.below / total) * 100;
  return `conic-gradient(var(--success) 0 ${a}%, var(--warning) 0 ${i}%, var(--danger) 0 ${w}%, var(--muted) 0)`;
}

const BANDS = ["meets", "improving", "below", "provisional"] as const;

/*
 * The spacing rule of the marks (design lane, 16 Nov): no two marks share a place on the screen and
 * no name sits under another mark. A mark is never hidden; what gives way is, in this order:
 *   1. a ring (an office or an area) that touches a larger ring slides to the nearest free place;
 *   2. a ring's name that would sit under another ring, or under a name already shown, is hidden;
 *   3. a pin (an inspection, an alert) that touches a ring, a shown name or another pin slides to
 *      the nearest free place, a few pixels, never far from where it is;
 *   4. a name that still touches a pin, and a place name that would sit under any mark or name, is
 *      hidden. A hidden name comes back while its mark is pointed at or has the keyboard focus
 *      (styles.css); beside a map the wall's key (`office-key.tsx`) keeps every office's name.
 * It reads and writes the DOM only (`translate` and `data-label-hidden`): nothing is counted or
 * re-rendered, and it runs again after the map moves, zooms or resizes.
 */
const SPACE = 6;
type Box = { x: number; y: number; w: number; h: number };
/** A mark's footprint: a ring is round, a pin or a name is a box. */
type Shape = { box: Box; round: boolean };
const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
};
const shiftBox = (b: Box, dx: number, dy: number): Box => ({ ...b, x: b.x + dx, y: b.y + dy });
const centreOf = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Whether two footprints touch (closer than `gap`). */
function clash(a: Shape, b: Shape, gap: number): boolean {
  const ca = centreOf(a.box);
  const cb = centreOf(b.box);
  if (a.round && b.round)
    return (
      Math.hypot(ca.x - cb.x, ca.y - cb.y) <
      Math.max(a.box.w, a.box.h) / 2 + Math.max(b.box.w, b.box.h) / 2 + gap
    );
  if (a.round || b.round) {
    const [round, rect] = a.round ? [a, b] : [b, a];
    const c = centreOf(round.box);
    const nx = Math.max(rect.box.x, Math.min(c.x, rect.box.x + rect.box.w));
    const ny = Math.max(rect.box.y, Math.min(c.y, rect.box.y + rect.box.h));
    return Math.hypot(c.x - nx, c.y - ny) < Math.max(round.box.w, round.box.h) / 2 + gap;
  }
  return (
    a.box.x < b.box.x + b.box.w + gap &&
    b.box.x < a.box.x + a.box.w + gap &&
    a.box.y < b.box.y + b.box.h + gap &&
    b.box.y < a.box.y + a.box.h + gap
  );
}

/**
 * How far a ring or a pin may be moved from its true place (px). Past it the mark stays where it
 * is, touching its neighbour, and the NAME gives way instead: a mark is never hidden and never
 * drawn somewhere it is not.
 */
const MAX_MOVE = 28;

/** The nearest offset (within `reach` pixels) at which `me` touches none of `others`; none if it already touches nothing or nothing is free. */
function freeSpot(me: Shape, others: readonly Shape[], reach: number): [number, number] | null {
  const touches = (dx: number, dy: number) =>
    others.some((o) => clash({ ...me, box: shiftBox(me.box, dx, dy) }, o, SPACE));
  if (!touches(0, 0)) return null;
  for (let r = 6; r <= reach; r += 6) {
    for (let k = 0; k < 24; k++) {
      const angle = (k / 24) * Math.PI * 2;
      const dx = Math.cos(angle) * r;
      const dy = Math.sin(angle) * r;
      if (!touches(dx, dy)) return [dx, dy];
    }
  }
  return null;
}

export function spreadMarks(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>("[data-mark]").forEach((el) => {
    el.style.translate = "";
  });
  root
    .querySelectorAll("[data-label-hidden]")
    .forEach((el) => el.removeAttribute("data-label-hidden"));
  const move = (el: HTMLElement, by: [number, number] | null) => {
    if (by) el.style.translate = `${by[0]}px ${by[1]}px`;
  };

  // 1. Rings: the larger stays, the smaller slides.
  const rings = [
    ...root.querySelectorAll<HTMLElement>('[data-mark="cluster"]:not([data-hidden="true"])'),
  ]
    .map((el) => ({ el, part: el.querySelector<HTMLElement>('[data-mark-part="ring"]') }))
    .filter((r): r is { el: HTMLElement; part: HTMLElement } => r.part !== null)
    .sort((a, b) => b.part.offsetWidth - a.part.offsetWidth);
  const placed: Shape[] = [];
  for (const r of rings) {
    const me: Shape = { box: boxOf(r.part), round: true };
    const by = freeSpot(me, placed, MAX_MOVE);
    move(r.el, by);
    placed.push(by ? { ...me, box: shiftBox(me.box, by[0], by[1]) } : me);
  }

  // 2. A ring's name: hidden under another ring or an earlier name.
  const shown: Shape[] = [];
  const names: HTMLElement[] = [];
  rings.forEach((r, ri) => {
    const parts = r.el.querySelectorAll<HTMLElement>('[data-mark-part="label"]');
    for (const el of parts) {
      const me: Shape = { box: boxOf(el), round: false };
      if (me.box.w === 0) continue;
      // A name sits right under its own ring; if that place is taken it tries the place right
      // above the ring, and only then gives way. Only the other rings and the names shown count.
      const ring = placed[ri]!.box;
      const above = shiftBox(me.box, 0, ring.y - me.box.h - SPACE - me.box.y);
      const free = (box: Box) => {
        const shape: Shape = { box, round: false };
        return (
          !placed.some((o, i) => i !== ri && clash(shape, o, 2)) &&
          !shown.some((o) => clash(shape, o, 2))
        );
      };
      if (free(me.box)) {
        shown.push(me);
        names.push(el);
      } else if (parts.length === 1 && free(above)) {
        el.style.translate = `0px ${above.y - me.box.y}px`;
        shown.push({ box: above, round: false });
        names.push(el);
      } else el.setAttribute("data-label-hidden", "true");
    }
  });

  // 3. Pins (a place name that cannot be pressed is a name, not a mark): out from under rings,
  // shown names and each other.
  const isName = (el: HTMLElement) =>
    el.dataset.markKind === "label" && el.dataset.markPressable !== "true";
  const pinEls = [
    ...root.querySelectorAll<HTMLElement>('[data-mark="pin"]:not([data-hidden="true"])'),
  ];
  const pins = pinEls.filter((el) => !isName(el));
  const marks: Shape[] = [];
  for (const el of pins) {
    const me: Shape = { box: boxOf(el), round: false };
    const by = freeSpot(me, [...placed, ...shown, ...marks], MAX_MOVE);
    move(el, by);
    marks.push(by ? { ...me, box: shiftBox(me.box, by[0], by[1]) } : me);
  }

  // 4. Names that still touch a pin, then place names: hidden when they would sit under a mark or a shown name.
  const stillShown: Shape[] = [];
  for (const el of names) {
    const me: Shape = { box: boxOf(el), round: false };
    if (marks.some((o) => clash(me, o, 2))) el.setAttribute("data-label-hidden", "true");
    else stillShown.push(me);
  }
  for (const el of pinEls.filter(isName)) {
    const me: Shape = { box: boxOf(el), round: false };
    if (me.box.w === 0) continue;
    if ([...placed, ...marks, ...stillShown].some((o) => clash(me, o, 2)))
      el.setAttribute("data-label-hidden", "true");
    else stillShown.push(me);
  }
}

/** Runs the spacing rule while the map is on screen: after it moves, zooms or changes size, and when the marks change. */
function MarkSpacing({ marks }: { marks: string }) {
  const { map, isLoaded } = useMap();
  useEffect(() => {
    if (!map || !isLoaded) return;
    const root = map.getContainer();
    let frame = 0;
    const run = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => spreadMarks(root));
    };
    // A marker is added to the page a moment after the render that names it.
    const later = window.setTimeout(run, 120);
    run();
    map.on("moveend", run);
    map.on("zoomend", run);
    map.on("resize", run);
    map.on("idle", run);
    return () => {
      window.clearTimeout(later);
      cancelAnimationFrame(frame);
      map.off("moveend", run);
      map.off("zoomend", run);
      map.off("resize", run);
      map.off("idle", run);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `marks` is not read inside: a change of the marks is what re-runs the spacing
  }, [map, isLoaded, marks]);
  return null;
}

/*
 * A mark that opens something is a HeroUI Button with nothing of a button's look: the mark
 * inside it is the shape. Pointing at it, pressing it and focusing it each show (ui.md "Every
 * interactive element has every state").
 */
const MARK_BUTTON =
  "group/mark h-auto min-h-0 min-w-0 gap-1 rounded-control bg-transparent p-0 font-normal hover:bg-transparent data-[hovered=true]:bg-transparent data-[pressed=true]:bg-transparent";
/** The lift a mark's shape takes under the pointer and while pressed. */
const MARK_STATES =
  "transition-shadow group-data-[hovered=true]/mark:ring-[3px] group-data-[hovered=true]/mark:ring-foreground group-data-[pressed=true]/mark:ring-[3px] group-data-[pressed=true]/mark:ring-mark";

/**
 * The card a mark shows while it is pointed at, holds the keyboard focus or is tapped (owner
 * rule: a point on a map is a button with a popover on hover, focus and tap). A mouse or the
 * keyboard presses the mark to open its drawer, the card having shown already; a tap (touch)
 * shows the card first, and its own action opens the drawer. A tap elsewhere, or Escape, closes.
 */
function usePinnedCard() {
  const [pinned, setPinned] = useState(false);
  const holder = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!pinned) return;
    const away = (e: PointerEvent) => {
      if (!holder.current?.contains(e.target as Node)) setPinned(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPinned(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [pinned]);
  return { pinned, setPinned, holder };
}

/** The floating card over a mark: shown on hover and focus when `hover`, and while `pinned`. */
function MarkCard({
  pinned,
  hover,
  children,
}: {
  pinned: boolean;
  hover: boolean;
  children: ReactNode;
}) {
  return (
    <span
      aria-hidden={pinned ? undefined : true}
      className={clsx(
        "absolute inset-x-0 bottom-full z-10 justify-center pb-2",
        pinned
          ? "flex"
          : hover
            ? "pointer-events-none hidden group-focus-within/pin:flex group-hover/pin:flex group-data-[lit=true]/pin:flex"
            : "hidden",
      )}
    >
      <span className="block w-64 shrink-0 space-y-2 rounded-surface bg-overlay p-3 text-start text-sm text-foreground shadow-overlay">
        {children}
      </span>
    </span>
  );
}

/** A number that ticks (a short pop) when it changes, not when it first appears. */
function Ticking({ value, className, dir }: { value: string; className: string; dir?: "ltr" }) {
  const seen = useRef(value);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (seen.current === value) return;
    seen.current = value;
    setTick((n) => n + 1);
  }, [value]);
  return (
    <b key={tick} className={className} data-tick={tick > 0 || undefined} dir={dir}>
      {value}
    </b>
  );
}

function Cluster({
  c,
  markKey,
  hidden,
  largest,
  wall,
  onPress,
}: {
  c: MapCluster;
  /** `office:<id>` or `area:<id>`: what a list row of the same place shares. */
  markKey: string;
  /** The other zoom's rings: kept in the page, out of sight, so a zoom can split or merge them. */
  hidden: boolean;
  largest: number;
  wall: boolean;
  onPress?: () => void;
}) {
  const { t, band } = useI18n();
  const { n } = useFmt();
  const { map } = useMap();
  const { pinned, setPinned, holder } = usePinnedCard();
  const mark = useMarkState(markKey, markKey, hidden);
  const hover = useMarkHover(markKey);
  const { direct } = useContext(MarksContext);
  // Three sizes by share of the largest cluster, so a small area is still readable.
  const share = c.count / largest;
  const size = share > 0.6 ? "l" : share > 0.25 ? "m" : "s";
  const mix = c.bands ? BANDS.map((k) => `${band(k)} ${n(c.bands![k])}`).join(", ") : "";
  const ring = (
    <span
      data-mark-part="ring"
      data-mark-shape=""
      className={clsx(
        "grid place-items-center rounded-full shadow-overlay ring-2 ring-surface",
        // A height and a least width: a whole number sits in a circle, a rate widens it to a pill.
        wall
          ? { l: "h-20 min-w-20", m: "h-16 min-w-16", s: "h-12 min-w-12" }[size]
          : { l: "h-14 min-w-14", m: "h-11 min-w-11", s: "h-9 min-w-9" }[size],
        c.text && "px-1.5",
        !c.bands && "bg-muted",
        onPress && MARK_STATES,
      )}
      style={c.bands ? { background: ringOf(c.bands) } : undefined}
    >
      <Ticking
        dir={c.text ? undefined : "ltr"}
        value={c.text ?? n(c.count)}
        className={clsx(
          "grid place-items-center rounded-full bg-foreground font-bold whitespace-nowrap text-background",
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
      />
    </span>
  );
  const name = (
    <span
      data-mark-part="label"
      className={clsx(
        "rounded-control bg-overlay/90 px-1.5 font-medium whitespace-nowrap text-foreground shadow-surface",
        wall ? "text-lg" : "text-xs",
      )}
    >
      {c.name}
    </span>
  );
  const notes = c.notes?.length ? (
    <span className="flex flex-col items-center gap-0.5">
      {c.notes.map((note) => (
        <span
          key={note}
          data-mark-part="label"
          className="rounded-control bg-overlay/90 px-1.5 type-caption whitespace-nowrap text-muted shadow-surface"
        >
          {note}
        </span>
      ))}
    </span>
  ) : null;
  const base = c.label ?? t("oversight.map.cluster", { name: c.name, count: c.count, mix });
  const label = c.notes?.length ? `${base}. ${c.notes.join(". ")}` : base;
  return (
    <span
      ref={holder}
      className="group/pin relative flex items-center gap-2"
      data-mark="cluster"
      data-pinned={pinned || undefined}
      {...mark}
      {...hover}
    >
      {onPress ? (
        <Button
          aria-expanded={direct ? undefined : pinned}
          aria-haspopup={direct ? undefined : "dialog"}
          aria-label={label}
          aria-pressed={direct ? Boolean(mark["data-selected"]) : undefined}
          className={clsx(MARK_BUTTON, "flex-col items-center")}
          variant="ghost"
          onPress={(e) => {
            if (!direct && e.pointerType === "touch") setPinned((on) => !on);
            else onPress();
          }}
        >
          {ring}
          {name}
          {notes}
        </Button>
      ) : (
        <span aria-label={label} className="flex flex-col items-center gap-1" role="img">
          {ring}
          {name}
          {notes}
        </span>
      )}
      {onPress ? (
        <MarkCard hover pinned={pinned}>
          <span className="block font-medium">{c.name}</span>
          <span className="block text-muted">{base}</span>
          {pinned ? (
            <span className="flex gap-2">
              <Button
                fullWidth
                size="sm"
                variant="secondary"
                onPress={() => {
                  setPinned(false);
                  map?.easeTo({
                    center: [c.at[0], c.at[1]],
                    zoom: map.getZoom() + 2,
                    duration: motionMs("sweep"),
                  });
                }}
              >
                {t("oversight.map.zoomIn")}
              </Button>
              <Button
                fullWidth
                size="sm"
                variant="secondary"
                onPress={() => {
                  setPinned(false);
                  onPress();
                }}
              >
                {t("oversight.map.card.openList")}
              </Button>
            </span>
          ) : null}
        </MarkCard>
      ) : null}
    </span>
  );
}

function Pin({
  pin,
  wall,
  hidden,
  onPress,
}: {
  pin: MapPin;
  wall: boolean;
  hidden: boolean;
  onPress?: () => void;
}) {
  const { t } = useI18n();
  const key = markKeyOfPin(pin.id);
  const state = useMarkState(pin.id, key, hidden);
  const hoverEvents = useMarkHover(key);
  const { direct } = useContext(MarksContext);
  const { n } = useFmt();
  const box = wall ? "size-10" : pin.kind === "venue" ? "size-3.5" : "size-6";
  const states = onPress ? MARK_STATES : undefined;
  const mark =
    pin.kind === "emergency" ? (
      <span
        data-mark-shape=""
        className={clsx(
          "grid place-items-center rounded-control bg-danger text-danger-foreground shadow-overlay ring-2 ring-surface",
          box,
          states,
        )}
      >
        <TriangleExclamation aria-hidden className={wall ? "size-5" : "size-3.5"} />
      </span>
    ) : pin.kind === "inspection" ? (
      <span
        data-mark-shape=""
        className={clsx(
          "grid place-items-center rounded-control bg-overlay text-foreground shadow-overlay ring-[1.5px] ring-foreground",
          box,
          states,
        )}
      >
        {/* A stop of a day's route wears its place in the day instead of the checklist glyph. */}
        {pin.rank !== undefined ? (
          <span className="text-xs font-bold">{n(pin.rank)}</span>
        ) : (
          <ListCheck aria-hidden className={wall ? "size-5" : "size-3.5"} />
        )}
      </span>
    ) : pin.kind === "venue" ? (
      <span
        data-mark-shape=""
        className={clsx("block rounded-full bg-foreground ring-2 ring-surface", box)}
      />
    ) : pin.kind === "office" ? (
      <span
        data-mark-shape=""
        className={clsx(
          "flex items-center gap-1 rounded-control bg-foreground px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-background shadow-overlay ring-2 ring-surface",
          states,
        )}
      >
        <PlaceIcon aria-hidden className="size-3.5" />
        {pin.text}
      </span>
    ) : pin.kind === "label" ? (
      <span
        className={clsx(
          "flex min-h-6 items-center rounded-control border border-transparent bg-overlay/85 px-1.5 type-label whitespace-nowrap text-muted",
          onPress &&
            "group-data-[hovered=true]/mark:border-foreground group-data-[hovered=true]/mark:text-foreground group-data-[pressed=true]/mark:border-mark",
        )}
      >
        {pin.text}
      </span>
    ) : pin.kind === "gap" ? (
      <span
        data-mark-shape=""
        className={clsx(
          "grid place-items-center rounded-control border-2 border-dashed border-foreground text-xs font-bold shadow-overlay",
          // A place in the choice is filled: shape and tone change, not only a ring.
          pin.selected ? "bg-foreground text-background" : "bg-overlay text-foreground",
          box,
          states,
        )}
      >
        {pin.rank !== undefined ? n(pin.rank) : null}
      </span>
    ) : (
      <span
        data-mark-shape=""
        className={clsx(
          "grid place-items-center rounded-full bg-overlay shadow-overlay ring-[1.5px] ring-foreground",
          box,
          states,
        )}
      >
        {pin.licence ? (
          <LicenceMark status={pin.licence} />
        ) : (
          <BandShape
            band={
              pin.band === "meets" || pin.band === "improving" || pin.band === "below"
                ? pin.band
                : "provisional"
            }
          />
        )}
      </span>
    );
  // A tap (touch) shows the card first and the drawer opens from the card's own action; a mouse
  // or the keyboard opens the drawer at once, the card having shown on hover and on focus. A mark
  // the screen gave no card (a visit, an alert, an office) has its own name for one; a place's
  // name and a gap's tick are not cards' business: a tap on them acts at once.
  const { pinned, setPinned, holder } = usePinnedCard();
  const cardable = onPress !== undefined && pin.kind !== "label" && pin.kind !== "gap";
  const card =
    pin.card ?? (cardable ? <span className="block font-medium">{pin.label}</span> : null);
  // The card shows on hover and focus when the screen drew one, and for an office (its mark does
  // not say its count); a visit or an alert already has its tooltip.
  const hover =
    (direct && cardable) || pin.card !== undefined || (cardable && pin.kind === "office");
  // What the spacing rule reads (`spreadMarks`): where the mark is, what kind it is, and whether
  // it can be pressed (a place name that can be pressed is a mark, one that cannot is a label).
  const spacing = {
    "data-mark": "pin",
    "data-mark-kind": pin.kind,
    "data-mark-pressable": onPress ? "true" : "false",
  };
  const body = onPress ? (
    <Button
      aria-expanded={card && !direct ? pinned : undefined}
      aria-haspopup={direct ? undefined : "dialog"}
      aria-label={pin.label}
      aria-pressed={direct ? Boolean(state["data-selected"]) : undefined}
      // A venue's dot is small; its press target is not (24 px at least).
      className={clsx(MARK_BUTTON, pin.kind === "venue" && "p-[5px]!")}
      variant="ghost"
      onPress={(e) => {
        if (card && !direct && e.pointerType === "touch") setPinned((on) => !on);
        else onPress();
      }}
    >
      {mark}
    </Button>
  ) : (
    <span aria-label={pin.label} className="block" role="img">
      {mark}
    </span>
  );
  // The card is a picture of what the details hold: the mark's own name already says it aloud;
  // on a page's map, once tapped, it carries the action that opens the drawer (styles.css lifts
  // its marker). On a work surface a tap chooses the mark and the details open in the aside.
  return (
    <span
      ref={holder}
      {...spacing}
      {...state}
      {...hoverEvents}
      className="group/pin relative block"
      data-pinned={pinned || undefined}
    >
      {body}
      {pin.name ? (
        <span
          data-mark-part="chosen-name"
          className="pointer-events-none absolute top-full start-1/2 mt-1 hidden ltr:-translate-x-1/2 rtl:translate-x-1/2 rounded-control bg-overlay px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-foreground shadow-surface group-data-[selected=true]/pin:block"
        >
          {pin.name}
        </span>
      ) : null}
      {card ? (
        <MarkCard hover={hover} pinned={pinned}>
          {card}
          {pinned && onPress ? (
            <Button
              fullWidth
              size="sm"
              variant="secondary"
              onPress={() => {
                setPinned(false);
                onPress();
              }}
            >
              {t("oversight.map.card.open")}
            </Button>
          ) : null}
        </MarkCard>
      ) : null}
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
  selectedKey = null,
  onSelect,
  ariaLabel,
  wall = false,
  surface = false,
  fitKey,
  padding,
  focus,
  onBounds,
  draw,
  flush = false,
  reachPoints,
  legend,
  keepInView,
  className,
  children,
}: OversightMapProps) {
  const { dir, locale, t } = useI18n();
  const { mode } = useMode();
  const [zoom, setZoom] = useState(view.zoom);
  const [inView, setInView] = useState<MapBounds | null>(null);
  // MapLibre writes its own labels (the canvas, its controls, the credit toggle) in English unless
  // it is given the words: they come from the catalogue, in both languages.
  const mapLocale = useMemo(
    () => ({
      "Map.Title": t("oversight.map.title"),
      "Marker.Title": t("oversight.map.markerTitle"),
      "Popup.Close": t("oversight.map.popupClose"),
      "NavigationControl.ZoomIn": t("oversight.map.zoomIn"),
      "NavigationControl.ZoomOut": t("oversight.map.zoomOut"),
      "NavigationControl.ResetBearing": t("oversight.map.resetBearing"),
      "AttributionControl.ToggleAttribution": t("oversight.map.attributionToggle"),
      "ScrollZoomBlocker.CtrlMessage": t("oversight.map.scrollCtrl"),
      "ScrollZoomBlocker.CmdMessage": t("oversight.map.scrollCmd"),
      "TouchPanBlocker.Message": t("oversight.map.touchTwo"),
    }),
    [t],
  );
  const frame = useRef<HTMLDivElement>(null);
  // The loading veil's spinner is HeroUI's, named "Loading": name it in the page's language.
  useEffect(() => {
    const spinner = frame.current?.querySelector("[data-slot=map-loader-spinner]");
    spinner?.setAttribute("aria-label", t("oversight.map.loading"));
  }, [t]);
  // Too far out to tell an office's areas apart: one ring per office. The wall never zooms.
  const grouped = wide.length > 0 && (wall || zoom < AREA_ZOOM);
  const shown = grouped ? wide : clusters;
  // Both zooms' rings stay in the page and the other set is only out of sight, so a zoom can
  // split a ring into its areas and merge them again with motion (UI standard W9).
  const largestOf = (list: readonly MapCluster[]) => Math.max(1, ...list.map((c) => c.count));
  const largestWide = largestOf(wide);
  const largestAreas = largestOf(clusters);
  // Branch pins would sit under the rings while the map is far out.
  const ringed = new Set(shown.map((c) => c.id));
  // A place's name would sit on a ring drawn at the same point (an office's ring is drawn at one
  // of its areas): the ring wins.
  const ringAt = new Set(shown.map((c) => c.at.join()));
  const pinHidden = (p: MapPin) =>
    !(
      (p.kind !== "branch" || shown.length === 0 || zoom >= AREA_ZOOM) &&
      !(p.namedBy !== undefined && ringed.has(p.namedBy)) &&
      !(p.kind === "label" && ringAt.has(p.at.join()))
    );
  const clusterKey = (c: MapCluster, isWide: boolean) => `${isWide ? "office" : "area"}:${c.id}`;
  const visiblePins = pins.filter((p) => !pinHidden(p));

  // Pins arrive once per load; what pulses is worked out from what is in view.
  const [loaded, setLoaded] = useState(false);
  const [phase, setPhase] = useState<MarksState["phase"]>("wait");
  const [delays, setDelays] = useState<ReadonlyMap<string, number>>(() => new globalThis.Map());
  const arrivalIds = [
    ...shown.map((c) => ({ id: clusterKey(c, grouped), lng: c.at[0] })),
    ...visiblePins.map((p) => ({ id: p.id, lng: p.at[0] })),
  ]
    .sort((a, b) => a.lng - b.lng)
    .map((x) => x.id);
  useEffect(() => {
    // The map may never load (no WebGL): the marks must not stay hidden then.
    const timer = window.setTimeout(() => setLoaded(true), 5000);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (phase !== "wait" || !loaded || arrivalIds.length === 0) return;
    setDelays(
      new globalThis.Map(arrivalIds.map((id, i) => [id, arrivalDelay(i, arrivalIds.length)])),
    );
    setPhase("arriving");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `arrivalIds` follows the marks; the phase gate makes this run once
  }, [phase, loaded, arrivalIds.length]);
  useEffect(() => {
    if (phase !== "arriving") return;
    const timer = window.setTimeout(() => setPhase("live"), ARRIVE_TOTAL_MS + 160);
    return () => window.clearTimeout(timer);
  }, [phase]);
  const pulsing = useMemo(
    () =>
      pulsingIds(
        [
          ...shown.map((c) => ({
            id: clusterKey(c, grouped),
            at: c.at,
            attention: c.attention === true,
            rank: -1,
          })),
          ...visiblePins.map((p) => ({
            id: p.id,
            at: p.at,
            attention: p.attention === true,
            rank: p.priority ?? 0,
          })),
        ],
        inView,
        MAX_PULSING,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `shown` and `visiblePins` follow the props and the zoom
    [clusters, wide, pins, grouped, zoom, inView],
  );
  const marksState = useMemo<MarksState>(
    () => ({ selectedKey, pulsing, phase, delays, direct: surface }),
    [selectedKey, pulsing, phase, delays, surface],
  );

  // Names are drawn first, so a ring or a pin beside one is never under it.
  const names = pins.filter((p) => p.kind === "label");
  const marks = pins.filter((p) => p.kind !== "label");
  const pinMarker = (p: MapPin) => (
    <Map.Marker key={p.id} latitude={p.at[1]} longitude={p.at[0]}>
      <Map.MarkerContent>
        <Pin
          hidden={pinHidden(p)}
          pin={p}
          wall={wall}
          onPress={
            onSelect && !wall && p.pressable !== false ? () => onSelect("pin", p.id) : undefined
          }
        />
      </Map.MarkerContent>
      {p.card || surface || p.kind === "label" || p.kind === "office" ? null : (
        <Map.MarkerTooltip>{p.label}</Map.MarkerTooltip>
      )}
    </Map.Marker>
  );
  const clusterMarker = (c: MapCluster, isWide: boolean) => (
    <Map.Marker key={`${isWide ? "w" : "a"}-${c.id}`} latitude={c.at[1]} longitude={c.at[0]}>
      <Map.MarkerContent>
        <Cluster
          c={c}
          hidden={isWide ? !grouped : grouped}
          largest={isWide ? largestWide : largestAreas}
          markKey={clusterKey(c, isWide)}
          wall={wall}
          onPress={
            onSelect && !wall ? () => onSelect(isWide ? "wide" : "cluster", c.id) : undefined
          }
        />
      </Map.MarkerContent>
    </Map.Marker>
  );
  const rtl = dir === "rtl";
  const allPoints = [...clusters, ...wide].map((c) => c.at).concat(pins.map((p) => p.at));

  return (
    <div
      ref={frame}
      className={clsx(
        "oversight-map relative h-full min-h-64 w-full overflow-hidden",
        !flush && "rounded-surface",
        className,
      )}
      data-has-selection={selectedKey ? "true" : undefined}
    >
      <Map
        // MapLibre reads its words once, when the map is made: a new language makes a new map.
        key={locale}
        aria-label={ariaLabel}
        attributionControl={false}
        center={[view.centre[0], view.centre[1]]}
        // A map inside a page needs Ctrl or Command with the wheel, so it never steals the page's scroll.
        cooperativeGestures={!surface && !wall}
        locale={mapLocale}
        styles={MAP_STYLES}
        theme={mode}
        workerUrl={mapWorkerUrl}
        zoom={view.zoom}
      >
        <FitView
          centre={view.centre}
          fitKey={fitKey}
          focus={focus}
          hold={surface}
          points={allPoints.concat(
            shapes.flatMap((s) => (s.level === "reach" ? [] : [s.polygon[0]!, s.polygon[3]!])),
          )}
          wall={wall}
          zoom={view.zoom}
          // Geography never mirrors, the panels do: the start side is the right in Arabic.
          padding={
            padding
              ? {
                  top: padding.top,
                  bottom: padding.bottom,
                  left: rtl ? padding.end : padding.start,
                  right: rtl ? padding.start : padding.end,
                }
              : undefined
          }
          onBounds={(b) => {
            setInView(b);
            onBounds?.(b);
          }}
          onZoom={setZoom}
        />
        <LoadedProbe onLoaded={() => setLoaded(true)} />
        <KeepInView at={keepInView} />
        {shapes.length ? (
          <Shapes
            levels={levels}
            shapes={shapes}
            onSelect={onSelect ? (id) => onSelect("shape", id) : undefined}
          />
        ) : null}
        {draw ? <DrawLayer draw={draw} /> : null}
        <MarkSpacing
          marks={`${grouped ? "w" : "a"}|${wall ? "wall" : "map"}|${[
            ...shown.map((c) => c.id),
            ...visiblePins.map((p) => p.id),
          ].join(",")}`}
        />
        <MarksContext.Provider value={marksState}>
          {names.map(pinMarker)}
          {wide.map((c) => clusterMarker(c, true))}
          {clusters.map((c) => clusterMarker(c, false))}
          {marks.map(pinMarker)}
        </MarksContext.Provider>
        {wall ? null : (
          <>
            <SurfaceMapControls fit={(map) => fitPoints(map, reachPoints ?? allPoints, view)} />
            <div
              className="pointer-events-none absolute start-2 z-10 flex max-w-[calc(100%-4.5rem)] flex-col items-start gap-1"
              style={{ bottom: "calc(var(--sheet-h, 0px) + 0.5rem)" }}
            >
              <MapScale />
              {legend ? (
                <p className="rounded-control bg-background/80 px-1.5 py-0.5 type-caption text-muted">
                  {legend}
                </p>
              ) : null}
              <p className="rounded-control bg-background/70 px-1.5 py-0.5 type-caption text-muted">
                {MAP_ATTRIBUTION}
              </p>
            </div>
          </>
        )}
        {children}
      </Map>
      {wall ? (
        <p className="absolute end-2 bottom-1.5 z-10 rounded-control bg-background/70 px-1.5 py-0.5 text-lg text-muted">
          {MAP_ATTRIBUTION}
        </p>
      ) : null}
    </div>
  );
}
