import type {
  Band,
  CoverageMinutes,
  HeatMetric,
  RegisterLicenceFilter,
  SportKey,
} from "@academorix/oversight-api";

/*
 * What the map workspace shows lives in the address, so a link reproduces the view:
 * `?layers=academies,branches,areas&figures=participation&sport=football&month=2026-11-01`.
 * The filters use the register's own names (`scope`, `sport`, `band`, `status`), so the map and
 * the register read the same link. An old `?view=heat` or `?view=coverage` still lands on its
 * layer.
 */

/** Places and markers: switches, any number at once. */
export const SWITCH_LAYERS = [
  "academies",
  "branches",
  "venues",
  "offices",
  "areas",
  "zones",
  "findings",
  "corrective",
  "inspections",
  "cases",
] as const;
export type SwitchLayer = (typeof SWITCH_LAYERS)[number];

/** Heat and area figures: one at a time (board CcGisRules). */
export const FIGURE_LAYERS = [
  "overdue",
  "expiries",
  "incidents",
  "safeguarding",
  "participation",
  "coverage",
  "children",
] as const;
export type FigureLayer = (typeof FIGURE_LAYERS)[number];

export const DEFAULT_LAYERS: readonly SwitchLayer[] = ["academies", "branches", "areas"];
export const DEFAULT_COVERAGE_SPORT: SportKey = "swimming";
export const DEFAULT_MINUTES: CoverageMinutes = 20;

export const MAP_SPORTS: readonly SportKey[] = [
  "football",
  "swimming",
  "karate",
  "tennis",
  "gymnastics",
  "basketball",
  "athletics",
  "volleyball",
  "padel",
  "handball",
  "other",
];
export const MAP_BANDS: readonly Band[] = ["meets", "improving", "below", "provisional", "none"];
export const MAP_STATUSES: readonly RegisterLicenceFilter[] = [
  "any_licensed",
  "licensed",
  "conditions",
  "expiring",
  "lapsed",
  "paused_or_suspended",
  "paused",
  "suspended",
  "revoked",
  "applicant",
];

export interface MapView {
  layers: readonly SwitchLayer[];
  figures: FigureLayer | null;
  /** What a branch pin wears. */
  pinsBy: "band" | "licence";
  /** Participation and children: the hexagon grid, or by area. */
  showAs: "cells" | "areas";
  minutes: CoverageMinutes;
  month: string | null;
  /** An office id or an area id inside reach (the register's `scope`). */
  scope: string | null;
  sport: SportKey | null;
  band: Band | null;
  status: RegisterLicenceFilter | null;
}

/** The toolbar's three views are names for a figures layer, not pages. */
export type MapMode = "pins" | "heat" | "coverage";

export const modeOf = (figures: FigureLayer | null): MapMode =>
  figures === "coverage"
    ? "coverage"
    : figures === null || figures === "overdue" || figures === "expiries"
      ? "pins"
      : "heat";

/** The heat metric a figures layer asks the server for, when it is one. */
export const metricOf = (figures: FigureLayer | null): HeatMetric | null =>
  figures === "participation" ||
  figures === "children" ||
  figures === "incidents" ||
  figures === "safeguarding"
    ? figures
    : null;

const oneOf = <T extends string>(list: readonly T[], value: string | null): T | null =>
  list.find((x) => x === value) ?? null;

export function parseMapView(params: URLSearchParams): MapView {
  const rawLayers = params.get("layers");
  const layers =
    rawLayers === null
      ? DEFAULT_LAYERS
      : SWITCH_LAYERS.filter((l) => rawLayers.split(",").includes(l));
  // Old links named a page: `view=heat` is the participation layer, `view=coverage` coverage.
  const old = params.get("view");
  const figures =
    oneOf(FIGURE_LAYERS, params.get("figures")) ??
    (params.has("figures")
      ? null
      : old === "heat"
        ? "participation"
        : old === "coverage"
          ? "coverage"
          : null);
  const minutes = Number(params.get("minutes"));
  const month = params.get("month");
  return {
    layers,
    figures,
    pinsBy: params.get("pins") === "licence" ? "licence" : "band",
    showAs: params.get("as") === "areas" ? "areas" : "cells",
    minutes: minutes === 10 || minutes === 30 ? minutes : DEFAULT_MINUTES,
    month: month && /^\d{4}-\d{2}-\d{2}$/.test(month) ? month : null,
    scope: params.get("scope") || null,
    sport: oneOf(MAP_SPORTS, params.get("sport")),
    band: oneOf(MAP_BANDS, params.get("band")),
    status: oneOf(MAP_STATUSES, params.get("status")),
  };
}

const OWN = [
  "view",
  "layers",
  "figures",
  "pins",
  "as",
  "minutes",
  "month",
  "scope",
  "sport",
  "band",
  "status",
] as const;

/** The view written over an address: defaults are left out, everything else there is kept. */
export function withMapView(params: URLSearchParams, view: MapView): URLSearchParams {
  const out = new URLSearchParams(params);
  for (const key of OWN) out.delete(key);
  const layers = SWITCH_LAYERS.filter((l) => view.layers.includes(l));
  if (layers.join() !== SWITCH_LAYERS.filter((l) => DEFAULT_LAYERS.includes(l)).join())
    out.set("layers", layers.join(","));
  if (view.figures) out.set("figures", view.figures);
  if (view.pinsBy === "licence") out.set("pins", "licence");
  if (view.showAs === "areas") out.set("as", "areas");
  if (view.minutes !== DEFAULT_MINUTES) out.set("minutes", String(view.minutes));
  if (view.month) out.set("month", view.month);
  if (view.scope) out.set("scope", view.scope);
  if (view.sport) out.set("sport", view.sport);
  if (view.band) out.set("band", view.band);
  if (view.status) out.set("status", view.status);
  return out;
}

/** The register with the map's filters: the same academies as a list. */
export function registerLink(view: MapView): string {
  const out = new URLSearchParams();
  if (view.scope) out.set("scope", view.scope);
  if (view.sport) out.set("sport", view.sport);
  if (view.band) out.set("band", view.band);
  if (view.status) out.set("status", view.status);
  const query = out.toString();
  return query ? `/academies?${query}` : "/academies";
}

/** True when a point is inside what the map shows (west, south, east, north). */
export const inBounds = (
  at: readonly [number, number],
  bounds: readonly [number, number, number, number] | null,
): boolean =>
  bounds === null ||
  (at[0] >= bounds[0] && at[0] <= bounds[2] && at[1] >= bounds[1] && at[1] <= bounds[3]);
