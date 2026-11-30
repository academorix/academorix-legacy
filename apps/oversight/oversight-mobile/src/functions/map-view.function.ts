import type {
  AcademyRef,
  Band,
  ClockTime,
  InspectionKind,
  InspectionStatus,
  LicenceStatus,
  LocalizedText,
  MapAcademiesView,
} from "@academorix/oversight-api";

/*
 * The map (OM-M4): what the map draws, worked out from the server's map view. Places only, never
 * a person (the MAP domain's rule): a pin is a branch an academy published or the place of one of
 * today's visits; never a home, never a live location.
 *
 * Every mark carries a shape and an icon as well as a colour, so the colour is never the only
 * signal (AGENTS.md rule 6). The tones are the web map's (`apps/oversight/oversight/src/components/kit/kit.tsx`).
 *
 * Pure: no React Native import, so it runs in node (lib/map-view.test.ts).
 */

export type Tone = "success" | "warning" | "danger" | "default" | "accent";
export type MarkIcon =
  | "check"
  | "rising"
  | "cross"
  | "dashed"
  | "alert"
  | "clock"
  | "minus"
  | "pause"
  | "file"
  | "pin"
  | "flag";
/** The outline of a pin: a band is told by its shape as well as by its colour. */
export type MarkShape = "circle" | "square" | "diamond" | "ring";

export interface Mark {
  tone: Tone;
  icon: MarkIcon;
  shape: MarkShape;
}

export const BAND_MARK: Readonly<Record<Band, Mark>> = {
  meets: { tone: "success", icon: "check", shape: "circle" },
  improving: { tone: "warning", icon: "rising", shape: "square" },
  below: { tone: "danger", icon: "cross", shape: "diamond" },
  provisional: { tone: "default", icon: "dashed", shape: "ring" },
  none: { tone: "default", icon: "dashed", shape: "ring" },
};

export const LICENCE_MARK: Readonly<Record<LicenceStatus, Omit<Mark, "shape">>> = {
  licensed: { tone: "success", icon: "check" },
  conditions: { tone: "success", icon: "alert" },
  expiring: { tone: "warning", icon: "clock" },
  lapsed: { tone: "danger", icon: "minus" },
  paused: { tone: "warning", icon: "pause" },
  suspended: { tone: "danger", icon: "pause" },
  revoked: { tone: "danger", icon: "cross" },
  applicant: { tone: "default", icon: "file" },
};

export const VISIT_MARK: Readonly<Record<InspectionStatus, Omit<Mark, "shape">>> = {
  planned: { tone: "default", icon: "clock" },
  next: { tone: "accent", icon: "flag" },
  on_site: { tone: "warning", icon: "pin" },
  done: { tone: "success", icon: "check" },
  cancelled: { tone: "danger", icon: "minus" },
};

/** `[longitude, latitude]`, as the server and MapLibre both write it. */
export type LngLat = readonly [number, number];
/** `[west, south, east, north]`. */
export type Bounds = [number, number, number, number];

export interface BranchPin {
  kind: "branch";
  /** Unique on the map. */
  id: string;
  branchId: string;
  academy: AcademyRef;
  name: LocalizedText;
  at: LngLat;
  band: Band;
  score: number | null;
  licence: LicenceStatus;
}

export interface VisitPin {
  kind: "visit";
  id: string;
  inspectionId: string;
  academy: AcademyRef;
  at: LngLat;
  time: ClockTime;
  visitKind: InspectionKind;
  status: InspectionStatus;
}

export type MapPin = BranchPin | VisitPin;

export type MapLayer = "academies" | "visits";

/** The pins of one layer, in a stable order (academy name, then id) so a list beside it reads the same each time. */
export function pinsOf(view: MapAcademiesView | null | undefined, layer: MapLayer): MapPin[] {
  if (!view) return [];
  if (layer === "visits")
    return [...view.inspections]
      .sort((a, b) => a.time.localeCompare(b.time) || a.id.localeCompare(b.id))
      .map((i) => ({
        kind: "visit",
        id: `visit:${i.id}`,
        inspectionId: i.id,
        academy: i.academy,
        at: i.at,
        time: i.time,
        visitKind: i.kind,
        status: i.status,
      }));
  return [...view.branches]
    .sort(
      (a, b) =>
        a.academy.name.en.localeCompare(b.academy.name.en) || a.branchId.localeCompare(b.branchId),
    )
    .map((b) => ({
      kind: "branch",
      id: `branch:${b.branchId}`,
      branchId: b.branchId,
      academy: b.academy,
      name: b.name,
      at: b.at,
      band: b.band,
      score: b.score,
      licence: b.licence,
    }));
}

export function markOf(pin: MapPin): Mark {
  if (pin.kind === "branch") return BAND_MARK[pin.band];
  return { ...VISIT_MARK[pin.status], shape: "circle" };
}

const isPlace = ([lng, lat]: LngLat) =>
  Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90;

/**
 * The smallest box around the places, widened to at least `minSpan` degrees each way so one pin
 * (or pins on one street) does not zoom the map to the street level. `null` with no place.
 */
export function boundsOf(points: readonly LngLat[], minSpan = 0.02): Bounds | null {
  const places = points.filter(isPlace);
  if (places.length === 0) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lng, lat] of places) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  const widen = (lo: number, hi: number, limit: number): [number, number] => {
    const span = hi - lo;
    if (span >= minSpan) return [lo, hi];
    const pad = (minSpan - span) / 2;
    return [Math.max(-limit, lo - pad), Math.min(limit, hi + pad)];
  };
  [west, east] = widen(west, east, 180);
  [south, north] = widen(south, north, 90);
  return [west, south, east, north];
}

/** How many pins of each band a layer holds: the legend's counts (a band with none is left out). */
export function bandCounts(pins: readonly MapPin[]): { band: Band; count: number }[] {
  const order: Band[] = ["meets", "improving", "below", "provisional", "none"];
  const counts = new Map<Band, number>();
  for (const p of pins) if (p.kind === "branch") counts.set(p.band, (counts.get(p.band) ?? 0) + 1);
  return order.filter((b) => counts.has(b)).map((band) => ({ band, count: counts.get(band)! }));
}

/** The tile styles: the web map's open styles (`apps/oversight/oversight/src/functions/map-config.function.ts`), one per scheme. */
export const MAP_STYLES = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
} as const;

/** The attribution the tiles ask for, shown on every map. */
export const MAP_ATTRIBUTION = "© OpenStreetMap contributors © CARTO";
