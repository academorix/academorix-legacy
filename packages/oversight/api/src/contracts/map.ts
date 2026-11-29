import type { RegisterLicenceFilter } from "./academies";
import type {
  AcademyRef,
  AgeBand,
  AsOf,
  Band,
  BandedCount,
  BandMix,
  ClockTime,
  Count,
  Idempotent,
  InspectionKind,
  InspectionStatus,
  IsoDate,
  IsoDateTime,
  LicenceStatus,
  LngLat,
  LocalizedText,
  OfficialRef,
  Page,
  PageQuery,
  ReportsThrough,
  SportKey,
} from "./common";

/*
 * MAP domain: places and aggregates, never a person (design canvas, board CcGisRules).
 *
 * - Pins are branches and venues an academy published. Never a home, never a live location.
 * - A heat map is drawn from cells the server aggregated and suppressed. The grid is fixed: it
 *   never gets finer than the server's cells, however far the map is zoomed in. Athletes are
 *   counted where they train (the branch), never where they live; "children living here" is the
 *   statistics office's estimate, a public figure.
 * - One figures layer at a time, so two layers cannot be laid over each other to work out a small
 *   number. That is why `getHeatmap` takes one `metric`.
 * - No level D record is ever a map layer.
 *
 * `scope` is the view filter of every domain: an office id or an area id inside reach.
 */

// ---------------------------------------------------------------------------------------------
// Academies on the map
// ---------------------------------------------------------------------------------------------

export interface MapAreaCluster {
  areaId: string;
  centre: LngLat;
  /** Academies matching the filters whose main branch is in this area. */
  academies: number;
  athletes: Count;
  bands: BandMix;
  /** Academies counted here that have no branch location yet (still in the counts). */
  notOnMap: number;
  /** Licence states of the academies counted here, for the licence layer. */
  licences: {
    licensed: number;
    expiring: number;
    lapsed: number;
    pausedOrSuspended: number;
    applicants: number;
    /**
     * How many of them need attention (expiring, lapsed, paused or suspended): the licence
     * layer's number. The server adds it up, so a screen never decides which states count.
     */
    needsAttention: number;
  };
  /** Work in this area, for the layers that show it. */
  alerts: number;
  inspectionsDue: number;
  /** Past the date the risk plan set. Exact from the office level up, banded below it. */
  inspectionsOverdue: BandedCount;
  openFindings: number;
  correctiveOverdue: number;
  openCases: number;
}

/**
 * The same academies grouped by office, for a view too far out to tell the areas apart: every
 * number a ring can carry, added up by the server. The centre is among the office's areas.
 */
export interface MapOfficeCluster {
  officeId: string;
  centre: LngLat;
  academies: number;
  athletes: Count;
  bands: BandMix;
  licences: MapAreaCluster["licences"];
  inspectionsDue: number;
  inspectionsOverdue: BandedCount;
  openFindings: number;
  correctiveOverdue: number;
  openCases: number;
}

/** A branch an academy published: a place, with what the public register says about it. */
export interface MapBranchPin {
  branchId: string;
  academy: AcademyRef;
  name: LocalizedText;
  areaId: string;
  officeId: string;
  at: LngLat;
  band: Band;
  /** `null` while the academy has no score yet. */
  score: number | null;
  licence: LicenceStatus;
}

export interface MapAcademiesView {
  asOf: AsOf;
  /** Academies in reach, and how many match the filters. */
  total: number;
  matching: number;
  /** Academies counted in `areas` that have no branch location yet (still in the counts): the sum of the areas' `notOnMap`. */
  notOnMap: number;
  /** The areas with academies matching, the most academies first (a tie by area id). */
  areas: readonly MapAreaCluster[];
  offices: readonly MapOfficeCluster[];
  /** The work in view as one line per layer: the totals the layer list prints. */
  work: {
    openFindings: number;
    criticalFindings: number;
    correctiveOverdue: number;
    inspectionsToday: number;
    inspectionsOverdue: BandedCount;
    openCases: number;
    licencesExpiring: number;
  };
  /** Branches of the academies the official may open by name (the rest are in the clusters). */
  branches: readonly MapBranchPin[];
  /** Today's inspections in view, for the inspections layer. */
  inspections: readonly {
    id: string;
    at: LngLat;
    academy: AcademyRef;
    time: ClockTime;
    kind: InspectionKind;
    status: InspectionStatus;
  }[];
}

export interface MapAcademyRow {
  academy: AcademyRef;
  areaId: string;
  /** A place inside the area worth saying, when the academy gave one. */
  place?: LocalizedText;
  sports: readonly SportKey[];
  /** `null` for an applicant with no athletes yet. */
  athletes: Count | null;
  branches: number;
  /** False when the academy has no branch location yet. */
  onMap: boolean;
  /** An official asked the academy to add a branch location: when, and who. */
  locationAsk?: { on: IsoDate; by: OfficialRef };
  /** The caller may ask it for one: it is not on the map, nobody asked yet, and their role plans licences. */
  canAskForLocation: boolean;
  band: Band;
  score: number | null;
  licence: {
    number: string;
    status: LicenceStatus;
    validTo?: IsoDate;
    /** For `paused`: until when. For `applicant`: when the application was submitted. */
    date?: IsoDate;
  };
  reportsThrough: ReportsThrough;
  selfDeclared: boolean;
  canOpen: boolean;
  canPlanInspection: boolean;
}

export interface MapAcademiesQuery {
  scope?: string;
  sport?: SportKey;
  reportsThrough?: ReportsThrough;
  /** The register's band and licence filters, so the map and the register show the same set. */
  band?: Band;
  licenceStatus?: RegisterLicenceFilter;
}

// ---------------------------------------------------------------------------------------------
// Heat map
// ---------------------------------------------------------------------------------------------

/** The figures layers. One at a time. */
export type HeatMetric = "participation" | "children" | "incidents" | "safeguarding";

/**
 * What a cell shows. `value`: a number in one of the legend's bins. `suppressed`: under the
 * floor. `secondary`: hidden so a shown total cannot give a suppressed cell back. `noBase`: too
 * few children live here for a rate.
 */
export type HeatCellState = "value" | "suppressed" | "secondary" | "noBase";

export interface HeatBin {
  /** 0 is the lightest. */
  level: number;
  /** Lower bound, inclusive. */
  from: number;
  /** Upper bound, exclusive. Absent on the last bin ("40 and over"). */
  to?: number;
}

export interface HeatCell {
  id: string;
  /** The smallest area the cell lies in. */
  areaId: string;
  /** The cell's outline, closed (first point repeated last). */
  polygon: readonly LngLat[];
  centre: LngLat;
  state: HeatCellState;
  /** The shown value (a rate per 1,000, or a count), only when `state` is `value`. */
  value?: number;
  /** The legend bin of the value, only when `state` is `value`. */
  level?: number;
  /** Participation and children layers: the parts behind the value. */
  detail?: {
    athletes: Count;
    /** Children aged in the jurisdiction's range living here: the statistics office's estimate. */
    children: number;
    branches: number;
    girls: Count;
    boys: Count;
    byAge: readonly { band: AgeBand; athletes: Count }[];
    /** Change in the rate since the first month of the year, in percent. Absent when either month is hidden. */
    changePct?: number;
  };
}

/** One row of a layer shown by area (incidents, safeguarding, or participation "as areas"). */
export interface HeatAreaRow {
  areaId: string;
  state: HeatCellState;
  value?: number;
  level?: number;
  athletes?: Count;
  /** Incidents layer: the count behind the rate. */
  incidents?: Count;
  /** Safeguarding layer: concern alerts, banded for everyone but the safeguarding role. */
  concerns?: BandedCount;
}

/** A layer shown by area, grouped by office for a view too far out to tell the areas apart. */
export interface HeatOfficeRow extends Omit<HeatAreaRow, "areaId"> {
  officeId: string;
  /** Among the office's areas. */
  centre: LngLat;
}

export interface HeatmapQuery {
  metric: HeatMetric;
  /** `cells` (the hexagon grid) or `areas`. Incidents and safeguarding are always by area. */
  showAs?: "cells" | "areas";
  /** The month to show (`2026-11-01`). The latest the layer has when absent. */
  month?: IsoDate;
  sport?: SportKey;
  scope?: string;
}

export interface HeatmapView {
  metric: HeatMetric;
  showAs: "cells" | "areas";
  asOf: AsOf;
  /** The month shown, and the months the layer has (each suppressed by itself). */
  month: IsoDate;
  months: readonly IsoDate[];
  /** Figures to this date. A safety layer runs behind the calendar on purpose. */
  figuresTo: IsoDate;
  /** When the next month joins the layer, for a layer that runs behind. */
  nextMonthOn?: IsoDate;
  /** `per1000Children`, `per1000Athletes` or a plain `count`. */
  unit: "per1000Children" | "per1000Athletes" | "count";
  bins: readonly HeatBin[];
  /** About how large one cell is, in square kilometres. */
  cellKm2: number;
  cells: readonly HeatCell[];
  areas: readonly HeatAreaRow[];
  /** The rows of `areas` by office (empty for a layer shown as cells). Worked out by the server. */
  offices: readonly HeatOfficeRow[];
  /** How many cells or areas are hidden, for the line under the legend. */
  hidden: number;
}

// ---------------------------------------------------------------------------------------------
// Coverage
// ---------------------------------------------------------------------------------------------

export type CoverageMinutes = 10 | 20 | 30;

/** A place with children and no licensed venue for the sport within the drive time. */
export interface CoverageGap {
  id: string;
  rank: number;
  name: LocalizedText;
  /** The smallest area the place lies in. */
  areaId: string;
  at: LngLat;
  /** Children living there: the statistics office's estimate (a public figure). */
  children: number;
  /** Drive time to the nearest licensed venue for the sport. */
  nearestMinutes: number;
  /** Facilities the authority knows of that hold no licence. */
  knownFacilities: number;
  /** Applications or enquiries for a licence there. */
  applications: number;
  /** True when it is in the authority's licence plan. */
  inPlan: boolean;
}

export interface CoverageQuery {
  sport: SportKey;
  minutes: CoverageMinutes;
  scope?: string;
}

export interface CoverageView {
  sport: SportKey;
  minutes: CoverageMinutes;
  asOf: AsOf;
  /** Academies licensed for the sport, and their venues on the map. */
  licensedAcademies: number;
  venues: readonly { id: string; at: LngLat; areaId: string }[];
  /** The area within the drive time of each venue, as closed outlines. */
  reach: readonly { venueId: string; polygon: readonly LngLat[] }[];
  /** Children within and outside the drive time (statistics office estimates). */
  within: { children: number; of: number; pct: number };
  outside: { children: number; places: number };
  /** The places outside, most children first. */
  gaps: readonly CoverageGap[];
  /** How many more places are outside than `gaps` lists, and their children. */
  more: { places: number; children: number };
  /**
   * The sport's licence plan as saved (each sport has its own): the places of it in this view,
   * who saved it last and when. `null` when nothing is saved for the sport.
   */
  plan: {
    gapIds: readonly string[];
    children: number;
    savedBy: OfficialRef;
    savedAt: IsoDateTime;
  } | null;
  canPlan: boolean;
}

/** What a chosen set of gaps holds together (the "drawn area" card). */
export interface CoverageAreaView {
  gapIds: readonly string[];
  /** About how large the chosen places are together, in square kilometres. */
  km2: number;
  licensedVenues: number;
  /** Licensed academies there, in any sport. */
  academiesAnySport: number;
  children: number;
  /** Athletes of the sport training there. */
  athletes: Count;
}

export interface MapApi {
  getMapAcademies(query?: MapAcademiesQuery): Promise<MapAcademiesView>;
  /** The academies of one area, lowest band first. */
  listMapAreaAcademies(
    query: { areaId: string } & MapAcademiesQuery & PageQuery,
  ): Promise<Page<MapAcademyRow>>;
  getHeatmap(query: HeatmapQuery): Promise<HeatmapView>;
  getCoverage(query: CoverageQuery): Promise<CoverageView>;
  getCoverageArea(query: {
    sport: SportKey;
    minutes: CoverageMinutes;
    gapIds: readonly string[];
  }): Promise<CoverageAreaView>;
  /**
   * Adds the places chosen to the sport's licence plan (a place already in it stays once) and
   * answers the sport's whole plan. The plan is the authority's own: nothing is sent to an academy.
   */
  saveLicencePlan(
    input: { sport: SportKey; gapIds: readonly string[] } & Idempotent,
  ): Promise<{ gapIds: readonly string[] }>;
}
