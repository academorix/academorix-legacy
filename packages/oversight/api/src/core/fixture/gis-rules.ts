import type {
  GisAssistantRule,
  GisExchangeFormat,
  GisLayerRule,
  GisNeverOnMap,
  GisRules,
  GisRulesApi,
  GisWorkedCell,
} from "../../contracts/gis-rules";
import type { Capabilities } from "../../contracts/session";
import { exchangeKeyOf } from "./api-keys";
import type { FixtureRuntime } from "./runtime";

/*
 * GIS RULES on sample data: the rules of the map as one answer. The floor and the base are the
 * authority's profile; the rest is the product's, the same for every authority. The worked
 * example is invented (its figures are written here, not measured) and is cut by the very rule
 * it explains: a cell under the floor, a cell hidden because of it, a cell with no one in it.
 */

const layer = (
  id: GisLayerRule["id"],
  drawnAs: GisLayerRule["drawnAs"],
  level: GisLayerRule["level"],
  audience: GisLayerRule["audience"],
  refresh: GisLayerRule["refresh"],
  exchange: GisLayerRule["exchange"],
): Omit<GisLayerRule, "visibleToYou"> => ({
  id,
  drawnAs,
  source: id,
  level,
  audience,
  refresh,
  exchange,
});

const LAYERS: readonly Omit<GisLayerRule, "visibleToYou">[] = [
  layer("academies", { kind: "points" }, "A", "everyone", "nightly", "yes"),
  layer("venues", { kind: "points" }, "A", "officials_by_role", "nightly", "yes"),
  layer("areas", { kind: "areas" }, "A", "everyone", "on_new_version", "yes"),
  layer(
    "inspections",
    { kind: "branch_points" },
    "B",
    "licensing_inspectors",
    "nightly_and_today",
    "no",
  ),
  layer("corrective", { kind: "branch_points" }, "B", "licensing_inspectors", "nightly", "no"),
  layer(
    "participation",
    { kind: "hexagons_or_areas" },
    "C",
    "officials_by_role",
    "nightly_by_month",
    "aggregate_only",
  ),
  layer(
    "incidents",
    { kind: "areas" },
    "C",
    "licensing_inspectors_chair",
    "monthly_after_signoff",
    "aggregate_only",
  ),
  layer(
    "safeguarding",
    { kind: "areas", level: 1 },
    "C",
    "safeguarding_lead",
    "monthly_one_behind",
    "no",
  ),
  layer("children", { kind: "hexagons_or_areas" }, "A", "officials", "yearly", "yes"),
  layer("drive_time", { kind: "areas" }, "A", "officials", "nightly", "yes"),
  layer("planning", { kind: "areas" }, "A", "chosen_officials", "on_import", "authority_only"),
];

/** Whether this role may open the layer on the map. The server's rule, not the screen's. */
function visibleTo(id: GisLayerRule["id"], can: Capabilities): boolean {
  switch (id) {
    case "inspections":
    case "corrective":
      return can.sections.includes("inspections");
    case "safeguarding":
      return can.sections.includes("safeguarding") || can.viewSafeguardingByAcademy;
    default:
      return can.sections.includes("map");
  }
}

/** The cells of the worked example: athletes who train there, children who live there. */
const SAMPLE_CELLS: readonly { cell: string; athletes: number; childrenLiving: number }[] = [
  { cell: "a", athletes: 214, childrenLiving: 9300 },
  { cell: "b", athletes: 96, childrenLiving: 6100 },
  { cell: "c", athletes: 41, childrenLiving: 5200 },
  { cell: "d", athletes: 18, childrenLiving: 3400 },
  { cell: "e", athletes: 4, childrenLiving: 2900 },
  { cell: "f", athletes: 9, childrenLiving: 1800 },
  { cell: "g", athletes: 0, childrenLiving: 0 },
];

const per1000 = (athletes: number, children: number) =>
  Math.round((athletes / children) * 10_000) / 10;

/** The rule applied: the floor, then the next smallest where a total would give a cell away. */
function worked(minCount: number, rateBase: number): GisWorkedCell[] {
  const under = (c: (typeof SAMPLE_CELLS)[number]) => c.athletes > 0 && c.athletes < minCount;
  const empty = (c: (typeof SAMPLE_CELLS)[number]) => c.athletes === 0 && c.childrenLiving === 0;
  const hasUnder = SAMPLE_CELLS.some(under);
  // The district's total is on screen, so one cell under the floor could be worked out from the
  // others unless the next smallest cell goes too.
  const next = hasUnder
    ? [...SAMPLE_CELLS]
        .filter((c) => !under(c) && !empty(c))
        .sort((x, y) => x.athletes - y.athletes)[0]?.cell
    : undefined;
  return SAMPLE_CELLS.map((c): GisWorkedCell => {
    const base = { cell: c.cell, athletes: c.athletes, childrenLiving: c.childrenLiving };
    if (empty(c)) return { ...base, shows: { kind: "no_hexagon" } };
    if (under(c)) return { ...base, shows: { kind: "under_floor" } };
    if (c.cell === next) return { ...base, shows: { kind: "hidden_secondary" } };
    return c.childrenLiving >= rateBase
      ? { ...base, shows: { kind: "rate", per1000: per1000(c.athletes, c.childrenLiving) } }
      : { ...base, shows: { kind: "hidden_secondary" } };
  });
}

const OUT: readonly GisExchangeFormat[] = ["geojson", "csv", "wms", "wfs", "png"];
const NEVER: readonly GisNeverOnMap[] = [
  "child_point",
  "family_address",
  "safeguarding_at_place",
  "incident_detail",
  "live_location",
  "staff_home",
  "cell_under_floor",
  "other_country",
];
const ASSISTANT: readonly GisAssistantRule[] = [
  "role_only",
  "source_and_level",
  "never_a_child",
  "drafts_only",
  "no_enforcement",
  "where_it_runs",
];

export function gisRulesFixture(rt: FixtureRuntime): GisRulesApi {
  return {
    getGisRules: () =>
      rt.read("getGisRules", (): GisRules => {
        const { world, official } = rt.caller("map");
        const { minCount, rateBase } = world.profile;
        const cells = worked(minCount, rateBase);
        const shown = SAMPLE_CELLS.reduce((n, c) => n + c.athletes, 0);
        const living = SAMPLE_CELLS.reduce((n, c) => n + c.childrenLiving, 0);
        const area = world.areaOf[official.leaves[0]!].name;
        const hidden = cells.find((c) => c.shows.kind === "hidden_secondary");
        const under = cells.find((c) => c.shows.kind === "under_floor");
        const host = world.authority.hosts.officials;
        const exchangeKey = exchangeKeyOf(rt);
        const keyed = {
          keyId: exchangeKey?.id ?? null,
          keyState: exchangeKey?.state ?? ("none" as const),
        };
        const carried = LAYERS.filter(
          (l) => l.exchange === "yes" || l.exchange === "aggregate_only",
        );
        return {
          workedAt: world.workedOutAt,
          limits: { minCount, rateBase },
          layers: LAYERS.map((l) => ({ ...l, visibleToYou: visibleTo(l.id, official.can) })),
          aggregation: [
            { id: "fixed_grid", km2City: 36, km2Country: 250 },
            { id: "where_they_train" },
            { id: "floor", minCount },
            { id: "rate_base", rateBase },
            { id: "secondary" },
            { id: "each_month" },
            { id: "drawn_areas" },
            { id: "safety_coarse", incidentLagDays: 14, safeguardingLagMonths: 1 },
          ],
          example: {
            area,
            sample: true,
            cells,
            total: { athletes: shown, childrenLiving: living, per1000: per1000(shown, living) },
            hiddenBecause: { hidden: hidden?.cell ?? "", underFloor: under?.cell ?? "" },
          },
          never: NEVER,
          exchange: {
            out: OUT,
            links: [
              {
                id: "lnk_wms",
                format: "wms",
                layers: carried.map((l) => l.id),
                url: `https://${host}/ogc/wms?service=WMS&request=GetCapabilities`,
                ...keyed,
                createdOn: "2026-10-21",
              },
              {
                id: "lnk_wfs",
                format: "wfs",
                layers: carried.map((l) => l.id),
                url: `https://${host}/ogc/wfs?service=WFS&request=GetCapabilities`,
                ...keyed,
                createdOn: "2026-10-21",
              },
            ],
            geojsonSample: {
              cell: "hex-7-0417",
              area,
              month: "2026-11",
              athletes: null,
              rate: null,
              suppressed: true,
              childrenEstimate: 2900,
              level: "C",
            },
            in: { formats: ["geojson", "shapefile"], refusesPeople: true, projection: "WGS 84" },
          },
          assistant: ASSISTANT,
        };
      }),
  };
}
