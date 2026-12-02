import type { ApiKeyState } from "./api-keys";
import type { IsoDate, LocalizedText } from "./common";

/*
 * GIS RULES (design canvas, board CcGisRules): the rules a map obeys, written down once and sent
 * by the server so that the screen never states a rule of its own. It is a reference, read only:
 * which layers exist and for whom, how a heat map is aggregated and suppressed (with the
 * authority's own floor and base), what is never on a map, what leaves for the authority's own GIS
 * and the sample links that carry it, and what the Assistant does on a map page.
 *
 * The words are the app's catalogue, by id. The numbers (the floor, the base, the grid, the lags)
 * are the server's: a profile with a higher floor sends it here, and the page says it. A layer a
 * role may not open is still listed (the table is the rule), with `visibleToYou: false`.
 * Tile style URLs are not part of this contract: the app keeps them in one config
 * (`apps/oversight/oversight/src/functions/map-config.function.ts`).
 */

/** The privacy levels of apps/academorix/docs/src/internal/specs/oversight-api.md section 2. Level D is never a layer. */
export type GisLevel = "A" | "B" | "C";

export type GisLayerId =
  | "academies"
  | "venues"
  | "areas"
  | "inspections"
  | "corrective"
  | "participation"
  | "incidents"
  | "safeguarding"
  | "children"
  | "drive_time"
  | "planning";

export interface GisLayerRule {
  id: GisLayerId;
  /** What its shapes are: points, points at branches, or whole areas of one level of the geography. */
  drawnAs:
    | { kind: "points" }
    | { kind: "branch_points" }
    | { kind: "areas"; level?: number }
    | { kind: "hexagons_or_areas" };
  /** Where it comes from, as the catalogue words it (`oversight.gisRules.source.<id>`). */
  source: GisLayerId;
  level: GisLevel;
  audience:
    | "everyone"
    | "officials"
    | "officials_by_role"
    | "licensing_inspectors"
    | "licensing_inspectors_chair"
    | "safeguarding_lead"
    | "chosen_officials";
  refresh:
    | "nightly"
    | "nightly_and_today"
    | "nightly_by_month"
    | "monthly_after_signoff"
    | "monthly_one_behind"
    | "yearly"
    | "on_import"
    | "on_new_version";
  /** Whether the layer may leave in a file or a map link. */
  exchange: "yes" | "no" | "aggregate_only" | "authority_only";
  /** Whether this official's role may open it on the map. */
  visibleToYou: boolean;
}

export type GisAggregationStep =
  | { id: "fixed_grid"; km2City: number; km2Country: number }
  | { id: "where_they_train" }
  | { id: "floor"; minCount: number }
  | { id: "rate_base"; rateBase: number }
  | { id: "secondary" }
  | { id: "each_month" }
  | { id: "drawn_areas" }
  | { id: "safety_coarse"; incidentLagDays: number; safeguardingLagMonths: number };

export type GisNeverOnMap =
  | "child_point"
  | "family_address"
  | "safeguarding_at_place"
  | "incident_detail"
  | "live_location"
  | "staff_home"
  | "cell_under_floor"
  | "other_country";

/** One hexagon of the worked example: what it holds, and what the map shows for it. */
export interface GisWorkedCell {
  cell: string;
  athletes: number;
  childrenLiving: number;
  shows:
    | { kind: "rate"; per1000: number }
    | { kind: "under_floor" }
    | { kind: "hidden_secondary" }
    | { kind: "no_hexagon" };
}

export interface GisWorkedExample {
  /** The area the cells belong to, in the authority's own name for it. */
  area: LocalizedText;
  /** A worked sample, not a measured place: its figures are invented for the explanation. */
  sample: true;
  cells: readonly GisWorkedCell[];
  total: { athletes: number; childrenLiving: number; per1000: number };
  /** The one cell that is hidden only because another is under the floor. */
  hiddenBecause: { hidden: string; underFloor: string };
}

export type GisExchangeFormat = "geojson" | "csv" | "wms" | "wfs" | "png";

export interface GisExchangeLink {
  id: string;
  format: "wms" | "wfs";
  /** The layers the link carries: only layers whose `exchange` allows it, never a level C one with a count. */
  layers: readonly GisLayerId[];
  /**
   * The address on the authority's officials host. It carries **no key**: the GIS sends its key in
   * the `Authorization: Bearer` header, and every request is audited. The key is one of the
   * authority's `map_exchange` API keys (`listApiKeys`): `keyId` is the one this link is for
   * (the newest active one), `null` with `keyState: "none"` when no such key exists yet, in which
   * case the screen offers "Create a key".
   */
  url: string;
  keyId: string | null;
  /** The state of that key; `none` when there is no key. A link whose key is not `active` does not answer. */
  keyState: ApiKeyState | "none";
  createdOn: IsoDate;
}

export interface GisExchange {
  out: readonly GisExchangeFormat[];
  links: readonly GisExchangeLink[];
  /** What a suppressed hexagon looks like in a GeoJSON export: the shown values only. */
  geojsonSample: {
    cell: string;
    area: LocalizedText;
    month: string;
    athletes: null;
    rate: null;
    suppressed: true;
    childrenEstimate: number;
    level: GisLevel;
  };
  /** Which file kinds come in, and what stops an import. */
  in: { formats: readonly ("geojson" | "shapefile")[]; refusesPeople: true; projection: string };
}

export type GisAssistantRule =
  | "role_only"
  | "source_and_level"
  | "never_a_child"
  | "drafts_only"
  | "no_enforcement"
  | "where_it_runs";

export interface GisRules {
  /** The nightly run the layer figures are from. */
  workedAt: string;
  /** The floor and base of the authority's profile, as the rules above use them. */
  limits: { minCount: number; rateBase: number };
  layers: readonly GisLayerRule[];
  aggregation: readonly GisAggregationStep[];
  example: GisWorkedExample;
  never: readonly GisNeverOnMap[];
  exchange: GisExchange;
  assistant: readonly GisAssistantRule[];
}

export interface GisRulesApi {
  /** The rules a map obeys. Read only; needs the map section. */
  getGisRules(): Promise<GisRules>;
}
