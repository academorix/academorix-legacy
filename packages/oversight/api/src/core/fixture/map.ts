import type { Band, Count, LicenceStatus, LngLat, SportKey } from "../../contracts/common";
import type {
  CoverageAreaView,
  CoverageGap,
  CoverageMinutes,
  CoverageView,
  HeatAreaRow,
  HeatBin,
  HeatCell,
  HeatCellState,
  HeatmapQuery,
  HeatmapView,
  HeatOfficeRow,
  MapAcademiesQuery,
  MapAcademiesView,
  MapAcademyRow,
  MapApi,
  MapAreaCluster,
  MapOfficeCluster,
} from "../../contracts/map";
import { ApiError } from "../errors";
import { decodeCursor, encodeCursor } from "./paging";
import { LEAF_OFFICE, LEAVES, LOCAL_TODAY, OFFICES, type LeafSlot } from "./base";
import { caseFigures } from "./cases-data";
import { figuresOf, LEAF_CLUSTERS } from "./figures";
import { allInspections, inspectionFigures, inspectionLeaf } from "./inspections-data";
import { wholeOffices } from "./overview";
import { privacyFor, type Privacy } from "./privacy";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import type { World, WorldAcademy } from "./world";

/*
 * MAP domain on sample data: places and aggregates, never a person. Clusters are counts per
 * area; pins are branches; the heat map is a fixed grid of cells aggregated and suppressed here,
 * "server side"; coverage is drawn from venues and the statistics office's sample estimates.
 * Everything is cut to the caller's reach and the view before it is suppressed.
 */

// ---------------------------------------------------------------------------------------------
// Shares: how the national figures split by sport and by reporting route (the board's totals)
// ---------------------------------------------------------------------------------------------

/** Academies and athletes per sport, nationally (board CcWorld). */
const SPORTS: Record<SportKey, { academies: number; athletes: number }> = {
  football: { academies: 74, athletes: 7240 },
  swimming: { academies: 38, athletes: 3150 },
  karate: { academies: 19, athletes: 1460 },
  tennis: { academies: 21, athletes: 1380 },
  gymnastics: { academies: 12, athletes: 1290 },
  basketball: { academies: 16, athletes: 1120 },
  athletics: { academies: 9, athletes: 640 },
  volleyball: { academies: 7, athletes: 610 },
  padel: { academies: 8, athletes: 420 },
  handball: { academies: 5, athletes: 380 },
  generic: { academies: 5, athletes: 770 },
};
const ALL_ACADEMIES = 214;
const ALL_ATHLETES = 18460;
/** Academies reporting through each route, nationally. */
const THROUGH = { academorix: 41, portal: 151, import: 22 } as const;

/** Shares `total` over the areas by weight; largest remainder, so the parts add up exactly. */
function shareOver(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const exact = weights.map((w) => (total * w) / sum);
  const out = exact.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  for (const [, i] of exact.map((e, k) => [e - out[k]!, k] as const).sort((x, y) => y[0] - x[0])) {
    if (left <= 0) break;
    out[i]! += 1;
    left -= 1;
  }
  return out;
}

const ANY_LICENSED: readonly LicenceStatus[] = ["licensed", "conditions", "expiring"];

export const licenceMatches = (status: LicenceStatus, filter: MapAcademiesQuery["licenceStatus"]) =>
  filter === undefined ||
  (filter === "any_licensed"
    ? ANY_LICENSED.includes(status)
    : filter === "paused_or_suspended"
      ? status === "paused" || status === "suspended"
      : status === filter);

/** The share of one smallest area's academies a band and a licence filter keep. */
function shareIn(leaf: LeafSlot, q: Pick<MapAcademiesQuery, "band" | "licenceStatus">): number {
  const f = figuresOf([leaf]);
  const all = LEAF_CLUSTERS[leaf].academies;
  let share = 1;
  if (q.band) {
    const byBand: Record<Band, number> = {
      meets: f.bands.meets,
      improving: f.bands.improving,
      below: f.bands.below,
      provisional: f.provisional,
      none: Math.max(0, all - f.scored - f.provisional),
    };
    share *= byBand[q.band] / all;
  }
  if (q.licenceStatus) {
    const office = LEAF_OFFICE[leaf];
    const byStatus: Record<NonNullable<MapAcademiesQuery["licenceStatus"]>, number> = {
      any_licensed: f.licensed,
      licensed: Math.max(0, f.licensed - f.withConditions - f.expiringIn30Days),
      conditions: f.withConditions,
      expiring: f.expiringIn30Days,
      lapsed: f.lapsed,
      paused_or_suspended: f.pausedOrSuspended,
      // The sample world's pause is in the first office and its suspension in the third.
      paused: office === "a" ? f.pausedOrSuspended : 0,
      suspended: office === "c" ? f.pausedOrSuspended : 0,
      revoked: 0,
      applicant: f.applicants,
    };
    share *= byStatus[q.licenceStatus] / all;
  }
  return share;
}

/**
 * The part of every area's academies and athletes a filter keeps. A sport and a route are shared
 * out so the parts add up exactly; a band or a licence state is each area's own share. Two
 * filters together are an estimate (each one's share of the area, multiplied).
 */
export function filtered(
  query: MapAcademiesQuery,
): Record<LeafSlot, { academies: number; athletes: number }> {
  const sport = query.sport ? SPORTS[query.sport] : null;
  const route = query.reportsThrough ? THROUGH[query.reportsThrough] / ALL_ACADEMIES : 1;
  const academyParts = shareOver(
    Math.round((sport ? sport.academies : ALL_ACADEMIES) * route),
    LEAVES.map((l) => LEAF_CLUSTERS[l].academies),
  );
  const athletes = shareOver(
    Math.round((sport ? sport.athletes : ALL_ATHLETES) * route),
    LEAVES.map((l) => LEAF_CLUSTERS[l].athletes),
  );
  return Object.fromEntries(
    LEAVES.map((l, i) => {
      const share = shareIn(l, query);
      return [
        l,
        {
          academies: Math.round(academyParts[i]! * share),
          athletes: Math.round(athletes[i]! * share),
        },
      ];
    }),
  ) as Record<LeafSlot, { academies: number; athletes: number }>;
}

export const matches = (a: WorldAcademy, q: MapAcademiesQuery) =>
  (!q.sport || a.sports.includes(q.sport)) &&
  (!q.reportsThrough || a.reportsThrough === q.reportsThrough) &&
  (!q.band || a.band === q.band) &&
  licenceMatches(a.licence.status, q.licenceStatus);

/**
 * Inspections past the date the risk plan set, by smallest area (the board's office totals:
 * seven, six and six).
 */
const OVERDUE_INSPECTIONS: Record<LeafSlot, number> = {
  a1: 6,
  b1: 7,
  c1: 2,
  c2: 1,
  c3: 0,
  c4: 2,
  c5: 1,
};

/** Whether a sample academy has a branch on the map (an applicant has no location yet). */
export const onMap = (a: WorldAcademy) => a.licence.status !== "applicant";

export const BAND_ORDER: readonly Band[] = ["below", "improving", "provisional", "none", "meets"];

export function academyRow(
  { world, official }: Caller,
  a: WorldAcademy,
  state?: FixtureState,
): MapAcademyRow {
  const p = privacyFor(world.profile);
  const ask = state?.locationAsks[a.key];
  return {
    academy: { id: a.id, name: a.name },
    areaId: a.areaId,
    place: a.place,
    sports: a.sports,
    athletes: a.athletes === null ? null : p.count(a.athletes),
    branches: a.branches.length,
    onMap: onMap(a),
    locationAsk: ask ? { on: ask.on, by: world.officialRef(ask.by) } : undefined,
    canAskForLocation: !onMap(a) && !ask && official.can.planLicences,
    band: a.band,
    score: a.score,
    licence: a.licence,
    reportsThrough: a.reportsThrough,
    selfDeclared: Boolean(a.selfDeclared),
    canOpen: official.can.sections.includes("academies"),
    canPlanInspection: official.can.planInspections && a.licence.status !== "applicant",
  };
}

function academies(
  caller: Caller,
  leaves: readonly LeafSlot[],
  query: MapAcademiesQuery,
  state: FixtureState,
): MapAcademiesView {
  const { world } = caller;
  const p = privacyFor(world.profile);
  const part = filtered(query);
  const isFiltered = Boolean(
    query.sport || query.reportsThrough || query.band || query.licenceStatus,
  );
  const rows = leaves
    .map((l) => {
      const cluster = LEAF_CLUSTERS[l];
      const f = figuresOf([l]);
      const visits = inspectionFigures(state, [l]);
      const k = part[l].academies / cluster.academies;
      const scale = (n: number) => (isFiltered ? Math.round(n * k) : n);
      const named = world.academies.filter((a) => a.leaf === l && matches(a, query));
      // A band filter leaves that band only; a licence filter that state only.
      const band = (b: "meets" | "improving" | "below" | "provisional") =>
        query.band ? (query.band === b ? part[l].academies : 0) : scale(cluster.bands[b]);
      // A licence filter leaves the states it names; the others are not in the view at all.
      const other = filtered({ ...query, licenceStatus: undefined })[l].academies;
      const licence = (
        covered: readonly NonNullable<MapAcademiesQuery["licenceStatus"]>[],
        n: number,
      ) =>
        !query.licenceStatus
          ? scale(n)
          : covered.includes(query.licenceStatus)
            ? Math.min(part[l].academies, Math.round((n * other) / cluster.academies))
            : 0;
      const licences = {
        licensed: licence(
          ["any_licensed", "licensed", "conditions"],
          f.licensed - f.expiringIn30Days,
        ),
        expiring: licence(["any_licensed", "expiring"], f.expiringIn30Days),
        lapsed: licence(["lapsed"], f.lapsed),
        pausedOrSuspended: licence(
          ["paused_or_suspended", "paused", "suspended"],
          f.pausedOrSuspended,
        ),
        applicants: licence(["applicant"], f.applicants),
      };
      return {
        leaf: l,
        critical: scale(f.findings.critical),
        overdue: scale(OVERDUE_INSPECTIONS[l]),
        today: visits.today,
        athletes: part[l].athletes,
        cluster: {
          areaId: world.areaOf[l].id,
          centre: world.areaOf[l].centre,
          academies: part[l].academies,
          athletes: p.count(part[l].athletes),
          bands: {
            meets: band("meets"),
            improving: band("improving"),
            below: band("below"),
            provisional: band("provisional"),
          },
          notOnMap: named.filter((a) => !onMap(a)).length,
          licences: {
            ...licences,
            needsAttention: licences.expiring + licences.lapsed + licences.pausedOrSuspended,
          },
          alerts: scale(f.alerts.serious + f.alerts.warning + f.alerts.info),
          inspectionsDue: scale(visits.thisMonth - visits.done),
          // Exact from the office level up, banded below it.
          inspectionsOverdue: p.banded(scale(OVERDUE_INSPECTIONS[l]), wholeOffices([l])),
          openFindings: scale(f.findings.critical + f.findings.major + f.findings.minor),
          correctiveOverdue: scale(f.correctiveOverdue),
          openCases: scale(caseFigures(state, [l]).open),
        } satisfies MapAreaCluster,
      };
    })
    .filter((r) => r.cluster.academies > 0);
  // Most academies first: the server's order, so the list of areas is never ordered in a screen.
  const areas = rows
    .map((r) => r.cluster)
    .sort((a, b) => b.academies - a.academies || a.areaId.localeCompare(b.areaId));
  const sumOf = (own: readonly (typeof rows)[number][], pick: (a: MapAreaCluster) => number) =>
    own.reduce((n, r) => n + pick(r.cluster), 0);
  const today = allInspections(state).filter(
    (i) => i.date === LOCAL_TODAY && leaves.includes(inspectionLeaf(i)),
  );
  return {
    asOf: { at: world.workedOutAt, lateAcademies: 0 },
    total: leaves.reduce((n, l) => n + LEAF_CLUSTERS[l].academies, 0),
    matching: areas.reduce((n, a) => n + a.academies, 0),
    notOnMap: areas.reduce((n, a) => n + a.notOnMap, 0),
    areas,
    offices: OFFICES.map((o): MapOfficeCluster => {
      const own = rows.filter((r) => LEAF_OFFICE[r.leaf] === o);
      const total = sumOf(own, (a) => a.academies);
      return {
        officeId: world.officeOf[o].id,
        // The centre sits among the office's areas, pulled towards where its academies are.
        centre: [0, 1].map(
          (i) =>
            own.reduce((n, r) => n + r.cluster.centre[i]! * r.cluster.academies, 0) /
            Math.max(1, total),
        ) as [number, number],
        academies: total,
        athletes: p.count(own.reduce((n, r) => n + r.athletes, 0)),
        bands: {
          meets: sumOf(own, (a) => a.bands.meets),
          improving: sumOf(own, (a) => a.bands.improving),
          below: sumOf(own, (a) => a.bands.below),
          provisional: sumOf(own, (a) => a.bands.provisional),
        },
        licences: {
          licensed: sumOf(own, (a) => a.licences.licensed),
          expiring: sumOf(own, (a) => a.licences.expiring),
          lapsed: sumOf(own, (a) => a.licences.lapsed),
          pausedOrSuspended: sumOf(own, (a) => a.licences.pausedOrSuspended),
          applicants: sumOf(own, (a) => a.licences.applicants),
          needsAttention: sumOf(own, (a) => a.licences.needsAttention),
        },
        inspectionsDue: sumOf(own, (a) => a.inspectionsDue),
        // An office's own count is exact only when all of it is in view.
        inspectionsOverdue: p.banded(
          own.reduce((n, r) => n + r.overdue, 0),
          wholeOffices(own.map((r) => r.leaf)),
        ),
        openFindings: sumOf(own, (a) => a.openFindings),
        correctiveOverdue: sumOf(own, (a) => a.correctiveOverdue),
        openCases: sumOf(own, (a) => a.openCases),
      };
    }).filter((o) => o.academies > 0),
    work: {
      openFindings: sumOf(rows, (a) => a.openFindings),
      criticalFindings: rows.reduce((n, r) => n + r.critical, 0),
      correctiveOverdue: sumOf(rows, (a) => a.correctiveOverdue),
      inspectionsToday: today.length,
      inspectionsOverdue: p.banded(
        rows.reduce((n, r) => n + r.overdue, 0),
        wholeOffices(rows.map((r) => r.leaf)),
      ),
      openCases: sumOf(rows, (a) => a.openCases),
      licencesExpiring: sumOf(rows, (a) => a.licences.expiring),
    },
    branches: world.academies
      .filter((a) => onMap(a) && matches(a, query))
      .flatMap((a) =>
        a.branches.map((b) => ({
          branchId: b.id,
          academy: { id: a.id, name: a.name },
          name: b.name,
          areaId: b.areaId,
          officeId: a.officeId,
          at: b.at,
          band: a.band,
          score: a.score,
          licence: a.licence.status,
        })),
      )
      .filter((b) => leaves.some((l) => world.areaOf[l].id === b.areaId)),
    inspections: today.map((i) => ({
      id: i.id,
      at: world.academy(i.academy).branches[i.branch]!.at,
      academy: world.academyRef(i.academy),
      time: i.time,
      kind: i.kind,
      status: i.status,
    })),
  };
}

/** The named academies with a branch in an area, lowest band first. */
export function namedIn(
  world: World,
  leaf: LeafSlot,
  query: MapAcademiesQuery = {},
): WorldAcademy[] {
  const areaId = world.areaOf[leaf].id;
  return world.academies
    .filter(
      (a) => matches(a, query) && (a.leaf === leaf || a.branches.some((b) => b.areaId === areaId)),
    )
    .sort(
      (x, y) =>
        BAND_ORDER.indexOf(x.band) - BAND_ORDER.indexOf(y.band) || (x.score ?? 0) - (y.score ?? 0),
    );
}

// ---------------------------------------------------------------------------------------------
// Heat map: a fixed grid of cells, aggregated and suppressed here
// ---------------------------------------------------------------------------------------------

/** Cells per smallest area, and the circumradius of a cell in kilometres (about 36 km²). */
const CELLS: Record<LeafSlot, number> = { b1: 14, a1: 12, c1: 8, c4: 5, c2: 4, c5: 4, c3: 3 };
const CELL_KM = 3.72;
const CELL_KM2 = 36;

/** Athletes per 1,000 children, cell by cell (a fixed pattern; the board's worked cell leads). */
const RATES = [23.0, 15.7, 31.2, 7.9, 12.4, 44.6, 5.3, 18.6, 9.1, 27.3, 3.8, 14.2, 21.5, 6.4];

const MONTHS_2026 = Array.from(
  { length: 11 },
  (_, i) => `2026-${String(i + 1).padStart(2, "0")}-01`,
);

interface RawCell {
  id: string;
  leaf: LeafSlot;
  centre: LngLat;
  polygon: LngLat[];
  /** Athletes training here in the latest month, all sports. */
  athletes: number;
  /** Children living here (the statistics office's estimate, sample). */
  children: number;
  branches: number;
  /** A fixed 0..1 number per cell, for the splits that should differ from cell to cell. */
  seed: number;
}

const kmToDeg = (at: LngLat, x: number, y: number): LngLat => [
  at[0] + x / (111.32 * Math.cos((at[1] * Math.PI) / 180)),
  at[1] + y / 110.57,
];

/** The grid of one area: pointy hexagons spiralling out from its centre, on the landward side. */
function gridOf(world: World, leaf: LeafSlot): RawCell[] {
  const { centre, inland } = world.def.leaves[leaf];
  const candidates: { x: number; y: number; d: number }[] = [];
  for (let q = -5; q <= 5; q += 1)
    for (let r = -5; r <= 5; r += 1) {
      const x = CELL_KM * Math.sqrt(3) * (q + r / 2);
      const y = CELL_KM * 1.5 * r;
      // Keep the centre's own cell and everything landward of it.
      if (x * inland[0] + y * inland[1] < -CELL_KM * 0.6) continue;
      candidates.push({ x, y, d: Math.hypot(x, y) });
    }
  candidates.sort((a, b) => a.d - b.d || a.x - b.x || a.y - b.y);
  const picked = candidates.slice(0, CELLS[leaf]);
  // Athletes thin out with distance from the centre; the last cell of a larger area is a small one.
  const weights = picked.map((c, i) =>
    i === picked.length - 1 && picked.length >= 5 ? 0 : 1 / (1 + c.d / CELL_KM) ** 1.2,
  );
  const small = picked.length >= 5 ? 4 : 0;
  const athletes = shareOver(LEAF_CLUSTERS[leaf].athletes - small, weights);
  if (small) athletes[athletes.length - 1] = small;
  return picked.map((c, i) => {
    const at = kmToDeg(centre, c.x, c.y);
    const rate = RATES[(i * 3 + leaf.charCodeAt(1)) % RATES.length]!;
    const polygon = Array.from({ length: 7 }, (_, k) => {
      const a = (Math.PI / 180) * (60 * (k % 6) - 30);
      return kmToDeg(at, CELL_KM * Math.cos(a), CELL_KM * Math.sin(a));
    });
    return {
      id: `cell_${leaf}_${i + 1}`,
      leaf,
      centre: at,
      polygon,
      athletes: athletes[i]!,
      children: Math.max(100, Math.round((athletes[i]! / rate) * 10) * 100),
      branches: Math.max(1, Math.round(athletes[i]! / 220)),
      seed: ((i * 37 + leaf.charCodeAt(0) * 11 + leaf.charCodeAt(1) * 7) % 100) / 100,
    };
  });
}

const GRIDS = new Map<string, RawCell[]>();
function cellsOf(world: World, leaves: readonly LeafSlot[]): RawCell[] {
  return leaves.flatMap((l) => {
    const key = `${world.authority.id}:${l}`;
    if (!GRIDS.has(key)) GRIDS.set(key, gridOf(world, l));
    return GRIDS.get(key)!;
  });
}

const PARTICIPATION_BINS: readonly HeatBin[] = [
  { level: 0, from: 0, to: 5 },
  { level: 1, from: 5, to: 10 },
  { level: 2, from: 10, to: 20 },
  { level: 3, from: 20, to: 40 },
  { level: 4, from: 40 },
];
const CHILDREN_BINS: readonly HeatBin[] = [
  { level: 0, from: 0, to: 2000 },
  { level: 1, from: 2000, to: 4000 },
  { level: 2, from: 4000, to: 7000 },
  { level: 3, from: 7000, to: 10000 },
  { level: 4, from: 10000 },
];
const INCIDENT_BINS: readonly HeatBin[] = [
  { level: 0, from: 0, to: 4 },
  { level: 1, from: 4, to: 6 },
  { level: 2, from: 6, to: 8 },
  { level: 3, from: 8 },
];
const CONCERN_BINS: readonly HeatBin[] = [
  { level: 0, from: 0, to: 1 },
  { level: 1, from: 1, to: 3 },
  { level: 2, from: 3, to: 6 },
  { level: 3, from: 6 },
];

const levelOf = (bins: readonly HeatBin[], value: number) =>
  bins.reduce((level, b) => (value >= b.from ? b.level : level), 0);

/** Athletes of a cell in a month: growth of about 9% over the year, each month on its own. */
const inMonth = (athletes: number, monthIndex: number, last: number) =>
  Math.round(athletes * (1 - 0.083 * ((last - monthIndex) / Math.max(1, last))));

const stateOf = (c: Count): HeatCellState =>
  c.kind === "value" ? "value" : c.reason === "floor" ? "suppressed" : "secondary";

function participationCells(
  world: World,
  p: Privacy,
  leaves: readonly LeafSlot[],
  monthIndex: number,
  sport: SportKey | undefined,
): HeatCell[] {
  const share = sport ? SPORTS[sport].athletes / ALL_ATHLETES : 1;
  const last = MONTHS_2026.length - 1;
  const at = (c: RawCell, m: number) => Math.round(inMonth(c.athletes, m, last) * share);
  return leaves.flatMap((leaf) => {
    const cells = cellsOf(world, [leaf]);
    // An area's total shows, so one hidden cell takes the next smallest with it.
    const now = p.line(cells.map((c) => at(c, monthIndex)));
    const january = p.line(cells.map((c) => at(c, 0)));
    return cells.map((c, i) => {
      const athletes = now[i]!;
      const n = at(c, monthIndex);
      const state: HeatCellState =
        athletes.kind !== "value"
          ? stateOf(athletes)
          : c.children < world.profile.rateBase
            ? "noBase"
            : "value";
      const value = state === "value" ? Math.round((n / c.children) * 10000) / 10 : undefined;
      const girlsN = Math.round(n * (0.34 + c.seed * 0.1));
      const [girls, boys] = p.line([girlsN, n - girlsN]) as [Count, Count];
      const ages = shareOver(n, [0.24 - c.seed * 0.05, 0.4, 0.27 + c.seed * 0.05, 0.09]);
      const byAge = p.line(ages);
      const before = january[i]!.kind === "value" ? at(c, 0) : null;
      return {
        id: c.id,
        areaId: world.areaOf[leaf].id,
        polygon: c.polygon,
        centre: c.centre,
        state,
        value,
        level: value === undefined ? undefined : levelOf(PARTICIPATION_BINS, value),
        detail: {
          athletes,
          children: c.children,
          branches: c.branches,
          // A hidden cell's parts are hidden with it.
          girls: athletes.kind === "value" ? girls : { kind: "suppressed", reason: "secondary" },
          boys: athletes.kind === "value" ? boys : { kind: "suppressed", reason: "secondary" },
          byAge: (["u8", "8_11", "12_15", "16_17"] as const).map((band, k) => ({
            band,
            athletes:
              athletes.kind === "value"
                ? byAge[k]!
                : { kind: "suppressed" as const, reason: "secondary" as const },
          })),
          changePct:
            state === "value" && before && monthIndex > 0
              ? Math.round(((n - before) / before) * 100)
              : undefined,
        },
      };
    });
  });
}

/** The rows of a layer shown by area, grouped by office: one row per office with an area in view. */
function byOffice(
  world: World,
  leaves: readonly LeafSlot[],
  rowOf: (own: readonly LeafSlot[]) => Omit<HeatOfficeRow, "officeId" | "centre">,
): HeatOfficeRow[] {
  return OFFICES.flatMap((o) => {
    const own = leaves.filter((l) => LEAF_OFFICE[l] === o);
    if (!own.length) return [];
    const weight = own.reduce((n, l) => n + LEAF_CLUSTERS[l].academies, 0);
    return [
      {
        officeId: world.officeOf[o].id,
        centre: [0, 1].map(
          (i) =>
            own.reduce((n, l) => n + world.areaOf[l].centre[i]! * LEAF_CLUSTERS[l].academies, 0) /
            Math.max(1, weight),
        ) as [number, number],
        ...rowOf(own),
      },
    ];
  });
}

function heatmap(caller: Caller, leaves: readonly LeafSlot[], query: HeatmapQuery): HeatmapView {
  const { world, official } = caller;
  const p = privacyFor(world.profile);
  const byArea = query.metric === "incidents" || query.metric === "safeguarding";
  const showAs = byArea ? "areas" : (query.showAs ?? "cells");
  // Safety layers run a month behind: figures to the end of last month, the next on the 15th.
  const months = byArea ? MONTHS_2026.slice(0, -1) : MONTHS_2026;
  const month =
    query.month && months.includes(query.month) ? query.month : months[months.length - 1]!;
  const monthIndex = months.indexOf(month);
  const base = {
    metric: query.metric,
    showAs,
    asOf: { at: world.workedOutAt, lateAcademies: 0 },
    month,
    months,
    figuresTo: byArea ? "2026-10-31" : "2026-11-13",
    nextMonthOn: byArea ? "2026-12-15" : undefined,
    cellKm2: CELL_KM2,
  } as const;

  if (query.metric === "children") {
    const cells = cellsOf(world, leaves).map((c) => ({
      id: c.id,
      areaId: world.areaOf[c.leaf].id,
      polygon: c.polygon,
      centre: c.centre,
      state: "value" as const,
      value: c.children,
      level: levelOf(CHILDREN_BINS, c.children),
    }));
    return {
      ...base,
      unit: "count",
      bins: CHILDREN_BINS,
      cells,
      areas: [],
      offices: [],
      hidden: 0,
    };
  }

  if (query.metric === "participation") {
    const cells = participationCells(world, p, leaves, monthIndex, query.sport);
    if (showAs === "cells")
      return {
        ...base,
        unit: "per1000Children",
        bins: PARTICIPATION_BINS,
        cells,
        areas: [],
        offices: [],
        hidden: cells.filter((c) => c.state !== "value").length,
      };
    const share = query.sport ? SPORTS[query.sport].athletes / ALL_ATHLETES : 1;
    const totals = leaves.map((l) =>
      Math.round(inMonth(LEAF_CLUSTERS[l].athletes, monthIndex, MONTHS_2026.length - 1) * share),
    );
    const counts = p.line(totals);
    const areas: HeatAreaRow[] = leaves.map((l, i) => {
      const children = cellsOf(world, [l]).reduce((n, c) => n + c.children, 0);
      const state = stateOf(counts[i]!);
      const value =
        state === "value" ? Math.round((totals[i]! / children) * 10000) / 10 : undefined;
      return {
        areaId: world.areaOf[l].id,
        state,
        value,
        level: value === undefined ? undefined : levelOf(PARTICIPATION_BINS, value),
        athletes: counts[i]!,
      };
    });
    const offices = byOffice(world, leaves, (own) => {
      const n = own.reduce((sum, l) => sum + totals[leaves.indexOf(l)]!, 0);
      const children = cellsOf(world, own).reduce((sum, c) => sum + c.children, 0);
      const count = p.count(n);
      const value = count.kind === "value" ? Math.round((n / children) * 10000) / 10 : undefined;
      return {
        state: stateOf(count),
        value,
        level: value === undefined ? undefined : levelOf(PARTICIPATION_BINS, value),
        athletes: count,
      };
    });
    return {
      ...base,
      unit: "per1000Children",
      bins: PARTICIPATION_BINS,
      cells: [],
      areas,
      offices,
      hidden: areas.filter((a) => a.state !== "value").length,
    };
  }

  if (query.metric === "incidents") {
    // Per area, a count by month after sign-off; a count under the floor shows no rate.
    const totals = leaves.map((l) => {
      const f = figuresOf([l]).incidents;
      const n = f.injury + f.illness + f.behaviour + f.nearMiss;
      return Math.max(0, Math.round(n * (0.8 + 0.04 * ((monthIndex + l.charCodeAt(1)) % 6))));
    });
    const counts = p.line(totals);
    const areas: HeatAreaRow[] = leaves.map((l, i) => {
      const athletes = LEAF_CLUSTERS[l].athletes;
      const state = stateOf(counts[i]!);
      const value =
        state === "value" ? Math.round((totals[i]! / athletes) * 10000) / 10 : undefined;
      return {
        areaId: world.areaOf[l].id,
        state,
        value,
        level: value === undefined ? undefined : levelOf(INCIDENT_BINS, value),
        athletes: p.count(athletes),
        incidents: counts[i]!,
      };
    });
    const offices = byOffice(world, leaves, (own) => {
      const n = own.reduce((sum, l) => sum + totals[leaves.indexOf(l)]!, 0);
      const athletes = own.reduce((sum, l) => sum + LEAF_CLUSTERS[l].athletes, 0);
      const count = p.count(n);
      const value = count.kind === "value" ? Math.round((n / athletes) * 10000) / 10 : undefined;
      return {
        state: stateOf(count),
        value,
        level: value === undefined ? undefined : levelOf(INCIDENT_BINS, value),
        athletes: p.count(athletes),
        incidents: count,
      };
    });
    return {
      ...base,
      unit: "per1000Athletes",
      bins: INCIDENT_BINS,
      cells: [],
      areas,
      offices,
      hidden: areas.filter((a) => a.state !== "value").length,
    };
  }

  // Safeguarding: counts of concern alerts per area, banded for everyone but the safeguarding role.
  const exact = official.can.viewSafeguardingByAcademy;
  const concernsIn = (l: LeafSlot) =>
    Math.max(0, figuresOf([l]).concerns30Days - ((monthIndex + l.charCodeAt(1)) % 2));
  const row = (n: number, isExact: boolean) => {
    const concerns = p.banded(n, isExact);
    return {
      state: "value" as const,
      value: concerns.kind === "exact" ? concerns.n : undefined,
      level:
        concerns.kind === "exact"
          ? levelOf(CONCERN_BINS, concerns.n)
          : { none: 0, under: 1, atLeast: 3 }[concerns.band],
      concerns,
    };
  };
  const areas: HeatAreaRow[] = leaves.map((l) => ({
    areaId: world.areaOf[l].id,
    ...row(concernsIn(l), exact),
  }));
  // A small safety count is exact from the office level up: an office all in view shows its own.
  const offices = byOffice(world, leaves, (own) =>
    row(
      own.reduce((sum, l) => sum + concernsIn(l), 0),
      exact || wholeOffices(own),
    ),
  );
  return { ...base, unit: "count", bins: CONCERN_BINS, cells: [], areas, offices, hidden: 0 };
}

/** Athletes per 1,000 children in a set of areas, as the heat map would show it for the latest month. */
export function participationOf(
  world: World,
  leaves: readonly LeafSlot[],
): { kind: "value"; per1000: number } | { kind: "tooFew" } {
  const athletes = leaves.reduce((n, l) => n + LEAF_CLUSTERS[l].athletes, 0);
  const children = cellsOf(world, leaves).reduce((n, c) => n + c.children, 0);
  return athletes < Math.max(6, world.profile.minCount) || children < world.profile.rateBase
    ? { kind: "tooFew" }
    : { kind: "value", per1000: Math.round((athletes / children) * 10000) / 10 };
}

// ---------------------------------------------------------------------------------------------
// Coverage: children with no licensed venue for a sport within a drive time
// ---------------------------------------------------------------------------------------------

/** The eight named gaps (board CcCoverage), by the area slot each lies in. */
const GAPS: readonly {
  leaf: LeafSlot;
  children: number;
  minutes: number;
  facilities: number;
  applications: number;
  academiesAnySport: number;
}[] = [
  {
    leaf: "c1",
    children: 11400,
    minutes: 31,
    facilities: 1,
    applications: 0,
    academiesAnySport: 2,
  },
  { leaf: "a1", children: 8900, minutes: 74, facilities: 1, applications: 1, academiesAnySport: 1 },
  { leaf: "a1", children: 7600, minutes: 96, facilities: 2, applications: 0, academiesAnySport: 1 },
  { leaf: "c5", children: 6200, minutes: 38, facilities: 1, applications: 0, academiesAnySport: 1 },
  { leaf: "b1", children: 3900, minutes: 44, facilities: 1, applications: 0, academiesAnySport: 1 },
  { leaf: "c1", children: 3600, minutes: 27, facilities: 0, applications: 0, academiesAnySport: 1 },
  { leaf: "c5", children: 3100, minutes: 26, facilities: 0, applications: 0, academiesAnySport: 0 },
  { leaf: "a1", children: 2100, minutes: 33, facilities: 0, applications: 0, academiesAnySport: 0 },
];
const CHILDREN_ALL = 1_620_000;
/** Places outside each drive time that the list does not name, and their children. */
const MORE: Record<CoverageMinutes, { places: number; children: number }> = {
  10: { places: 33, children: 180_000 },
  20: { places: 14, children: 49_600 },
  30: { places: 3, children: 8_500 },
};
/** Average speed behind the sample's drive-time outlines, in kilometres per minute. */
const KM_PER_MINUTE = 0.75;

/** Licensed venues of a sport in an area: around its centre, on the landward side. */
function venuesOf(world: World, leaf: LeafSlot, sport: SportKey) {
  const { centre, inland } = world.def.leaves[leaf];
  const count = shareOver(
    SPORTS[sport].academies,
    LEAVES.map((l) => LEAF_CLUSTERS[l].academies),
  )[LEAVES.indexOf(leaf)]!;
  return Array.from({ length: count }, (_, i) => {
    const turn = (i * 137.5 * Math.PI) / 180;
    const d = 3 + ((i * 5) % 17);
    const x = inland[0] * d + Math.cos(turn) * (2 + (i % 4) * 2.5);
    const y = inland[1] * d + Math.sin(turn) * (2 + (i % 4) * 2.5);
    return {
      id: `venue_${sport}_${leaf}_${i + 1}`,
      at: kmToDeg(centre, x, y),
      areaId: world.areaOf[leaf].id,
    };
  });
}

const circle = (at: LngLat, km: number): LngLat[] =>
  Array.from({ length: 25 }, (_, k) => {
    const a = (k % 24) * ((2 * Math.PI) / 24);
    return kmToDeg(at, km * Math.cos(a), km * Math.sin(a));
  });

const gapId = (i: number) => `gap_${i + 1}`;

export function coverage(
  rt: FixtureRuntime,
  caller: Caller,
  leaves: readonly LeafSlot[],
  sport: SportKey,
  minutes: CoverageMinutes,
): CoverageView {
  const { world, official } = caller;
  const plan = rt.state.licencePlans[sport];
  const view = leaves.reduce((n, l) => n + LEAF_CLUSTERS[l].athletes, 0) / ALL_ATHLETES;
  const whole = leaves.length === LEAVES.length;
  const gaps: CoverageGap[] = GAPS.map((g, i) => ({ g, i }))
    .filter(({ g }) => g.minutes > minutes && leaves.includes(g.leaf))
    .map(({ g, i }, rank) => ({
      id: gapId(i),
      rank: rank + 1,
      name: world.def.gapPlaces[i]!.name,
      areaId: world.areaOf[g.leaf].id,
      at: world.def.gapPlaces[i]!.at,
      children: g.children,
      nearestMinutes: g.minutes,
      knownFacilities: g.facilities,
      applications: g.applications,
      inPlan: Boolean(plan?.gapIds.includes(gapId(i))),
    }));
  const more = {
    places: whole ? MORE[minutes].places : Math.round(MORE[minutes].places * view),
    children: whole
      ? MORE[minutes].children
      : Math.round((MORE[minutes].children * view) / 100) * 100,
  };
  const of = whole ? CHILDREN_ALL : Math.round((CHILDREN_ALL * view) / 100) * 100;
  const outside = gaps.reduce((n, g) => n + g.children, 0) + more.children;
  const venues = leaves.flatMap((l) => venuesOf(world, l, sport));
  const saver = plan ? world.officials.find((o) => o.id === plan.savedBy) : undefined;
  const planned = plan ? gaps.filter((g) => plan.gapIds.includes(g.id)) : [];
  return {
    sport,
    minutes,
    asOf: { at: world.workedOutAt, lateAcademies: 0 },
    licensedAcademies: venues.length,
    venues,
    reach: venues.map((v) => ({ venueId: v.id, polygon: circle(v.at, minutes * KM_PER_MINUTE) })),
    within: { children: of - outside, of, pct: Math.round(((of - outside) / of) * 100) },
    outside: { children: outside, places: gaps.length + more.places },
    gaps,
    more,
    plan:
      plan && saver
        ? {
            gapIds: planned.map((g) => g.id),
            children: planned.reduce((n, g) => n + g.children, 0),
            savedBy: world.officialRef(saver.key),
            savedAt: plan.savedAt,
          }
        : null,
    canPlan: official.can.planLicences,
  };
}

export const SPORTS_KEYS = Object.keys(SPORTS) as SportKey[];

export function mapFixture(rt: FixtureRuntime): MapApi {
  const checkSport = (sport: SportKey | undefined) => {
    if (sport !== undefined && !SPORTS_KEYS.includes(sport))
      throw new ApiError("invalid_argument", "Unknown sport.", [
        { field: "sport", message: "Unknown sport." },
      ]);
  };
  /** The gaps a caller may name: those in an area of their reach. Any other id is `not_found`. */
  const gapsIn = (caller: Caller, gapIds: readonly string[]) => {
    const picked = gapIds.map((id) => GAPS.findIndex((_, i) => gapId(i) === id));
    if (picked.some((i) => i < 0 || !caller.official.leaves.includes(GAPS[i]!.leaf)))
      throw new ApiError("not_found", "Not found.");
    return [...new Set(picked)];
  };
  return {
    getMapAcademies: (query = {}) =>
      rt.read("getMapAcademies", () => {
        const caller = rt.caller("map");
        checkSport(query.sport);
        return academies(caller, rt.leavesFor(caller, query.scope), query, rt.state);
      }),

    listMapAreaAcademies: ({ areaId, cursor, limit = 25, ...query }) =>
      rt.read("listMapAreaAcademies", () => {
        const caller = rt.caller("map");
        checkSport(query.sport);
        const leaves = rt.leavesFor(caller, areaId);
        if (limit < 1 || limit > 100)
          throw new ApiError("invalid_argument", "The limit is 1 to 100.", [
            { field: "limit", message: "1 to 100" },
          ]);
        const named = [
          ...new Map(
            leaves.flatMap((l) => namedIn(caller.world, l, query)).map((a) => [a.id, a]),
          ).values(),
        ];
        const start = decodeCursor(cursor, named.length);
        const part = filtered(query);
        return {
          items: named.slice(start, start + limit).map((a) => academyRow(caller, a, rt.state)),
          nextCursor: start + limit < named.length ? encodeCursor(start + limit) : undefined,
          // Every academy of the area counts; the sample world can name only some of them.
          total: Math.max(
            named.length,
            leaves.reduce((n, l) => n + part[l].academies, 0),
          ),
        };
      }),

    getHeatmap: (query) =>
      rt.read("getHeatmap", () => {
        const caller = rt.caller("map");
        checkSport(query.sport);
        if (query.month !== undefined && !MONTHS_2026.includes(query.month))
          throw new ApiError("invalid_argument", "Unknown month.", [
            { field: "month", message: "Unknown month." },
          ]);
        return heatmap(caller, rt.leavesFor(caller, query.scope), query);
      }),

    getCoverage: ({ sport, minutes, scope }) =>
      rt.read("getCoverage", () => {
        const caller = rt.caller("map");
        checkSport(sport);
        return coverage(rt, caller, rt.leavesFor(caller, scope), sport, minutes);
      }),

    getCoverageArea: ({ sport, gapIds }) =>
      rt.read("getCoverageArea", (): CoverageAreaView => {
        const caller = rt.caller("map");
        checkSport(sport);
        const picked = gapsIn(caller, gapIds).map((i) => GAPS[i]!);
        const p = privacyFor(caller.world.profile);
        return {
          gapIds: [...new Set(gapIds)],
          // A place is taken as fifteen cells of the fixed grid.
          km2: picked.length * 15 * CELL_KM2,
          licensedVenues: 0,
          academiesAnySport: picked.reduce((n, g) => n + g.academiesAnySport, 0),
          children: picked.reduce((n, g) => n + g.children, 0),
          // Nobody trains the sport where there is no venue for it; a handful travel in.
          athletes: p.count(picked.length ? 4 : 0),
        };
      }),

    saveLicencePlan: ({ sport, gapIds, idempotencyKey }) =>
      rt.write("saveLicencePlan", idempotencyKey, () => {
        const caller = rt.caller("map");
        if (!caller.official.can.planLicences)
          throw new ApiError("permission_denied", "Your role cannot change the licence plan.");
        checkSport(sport);
        const before = rt.state.licencePlans[sport]?.gapIds ?? [];
        const added = gapsIn(caller, gapIds)
          .map(gapId)
          .filter((id) => !before.includes(id));
        // Adding nothing new leaves the plan, and who saved it last, as they were.
        if (added.length)
          rt.state.licencePlans[sport] = {
            gapIds: [...before, ...added],
            savedBy: caller.official.id,
            savedAt: caller.world.now,
          };
        return { gapIds: [...before, ...added] };
      }),
  };
}
