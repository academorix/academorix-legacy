import type { AgeBand, Rate, SportKey } from "../contracts/common";
import { GENERIC_SPORT } from "../core/sports";
import type {
  ParticipationApi,
  ParticipationFilterKey,
  ParticipationFilters,
  ParticipationPeriod,
  ParticipationQuery,
  ParticipationRefusal,
  ParticipationView,
  PathwayView,
  RetentionRow,
  SportAgeRow,
} from "../contracts/participation";
import { PARTICIPATION_FILTERS } from "../contracts/participation";
import { ApiError } from "../core/errors";
import type { LeafSlot } from "./base";
import { figuresOf } from "./figures";
import {
  ACTIVE_BY_MONTH,
  AGE_BANDS,
  ATTENDANCE_PCT,
  CHANNEL_SHARE,
  cellsFor,
  GIRLS_SHARE_START,
  NEW_REGISTRATIONS_30D,
  PARTICIPATION_SPORTS,
  PERIOD_FACTOR,
  RETENTION,
  UAQ_HIDDEN,
  type SportAgeCells,
} from "./participation-data";
import { privacyFor, type Privacy } from "./privacy";
import type { Caller, FixtureRuntime } from "./runtime";

/*
 * PARTICIPATION on sample data: the board's margins (CcWorld, CcParticipation) for any place in
 * the caller's reach, cut to reach before anything is counted and suppressed here, never by a
 * screen. A filter combination that would show fewer than the floor is refused whole.
 */

const PERIODS: Record<ParticipationPeriod, { from: string; to: string }> = {
  "30d": { from: "2026-10-14", to: "2026-11-13" },
  term: { from: "2026-09-01", to: "2026-11-13" },
  year: { from: "2025-11-14", to: "2026-11-13" },
};

const NATIONAL = ACTIVE_BY_MONTH[ACTIVE_BY_MONTH.length - 1]!.n;
const SPORTS = new Set<string>(PARTICIPATION_SPORTS);
const BANDS = new Set<string>(AGE_BANDS);
const COHORT = "2025-11-01";

const sumOf = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** The cells the filters pick, whole numbers: `[sport][band]`, the channel share applied. */
function pick(cells: SportAgeCells, f: ParticipationFilters): number[][] {
  const channel = f.reportsThrough ? CHANNEL_SHARE[f.reportsThrough] : 1;
  return cells.all.map((row, s) =>
    row.map((all, a) => {
      if (f.sport && PARTICIPATION_SPORTS[s] !== f.sport) return 0;
      if (f.age && AGE_BANDS[a] !== f.age) return 0;
      const girls = cells.girls[s]![a]!;
      const base = f.gender === "girls" ? girls : f.gender === "boys" ? all - girls : all;
      return Math.round(base * channel);
    }),
  );
}

const sizeOf = (m: readonly (readonly number[])[]) => sumOf(m.map(sumOf));

function tableOf(
  p: Privacy,
  leaves: readonly LeafSlot[],
  filters: ParticipationFilters,
  m: number[][],
): ParticipationView["bySportAge"] {
  const bands: readonly AgeBand[] = filters.age ? [filters.age] : AGE_BANDS;
  const cols = bands.map((b) => AGE_BANDS.indexOf(b));
  const named = PARTICIPATION_SPORTS.map((s, i) => ({ s, i })).filter(({ i }) => sumOf(m[i]!) > 0);
  const raw = named.map(({ i }) => cols.map((c) => m[i]![c]!));
  let counted = p.table(raw);
  // The small place's table is the board's: the cells it hides are marked as it marks them.
  const board =
    leaves.length === 1 &&
    leaves[0] === "c3" &&
    !filters.sport &&
    !filters.age &&
    !filters.gender &&
    !filters.reportsThrough;
  if (board) {
    // The board hides exactly the cell under the floor and the three that protect it; the
    // general rule below would pick other cells, so the board's table replaces its answer (only
    // where one cell is under the floor, as on the board).
    const own = raw.map((r) => r.map((v) => p.count(v)));
    if (own.flat().filter((c) => c.kind === "suppressed").length === 1) {
      for (const [r, c] of UAQ_HIDDEN)
        if (own[r]?.[c]?.kind === "value") own[r]![c] = { kind: "suppressed", reason: "secondary" };
      counted = own;
    }
  }
  let underFloor = 0;
  let secondary = 0;
  for (const cell of counted.flat())
    if (cell.kind === "suppressed") {
      if (cell.reason === "floor") underFloor += 1;
      else secondary += 1;
    }
  const rows: SportAgeRow[] = named.map(({ s }, r) => ({
    sport: s === GENERIC_SPORT ? null : (s as SportKey),
    cells: counted[r]!,
    total: p.count(sumOf(raw[r]!)),
  }));
  return {
    bands,
    rows,
    totals: cols.map((_, c) => p.count(sumOf(raw.map((r) => r[c]!)))),
    total: p.count(sizeOf(raw)),
    suppression: { underFloor, secondary },
  };
}

function retention(
  p: Privacy,
  world: Caller["world"],
  leaves: readonly LeafSlot[],
  factor: number,
): ParticipationView["retention"] {
  const rows: (RetentionRow & { raw: number })[] = [...leaves]
    .sort((a, b) => RETENTION[b].joined - RETENTION[a].joined)
    .map((l) => {
      const r = RETENTION[l];
      const joined = Math.round(r.joined * factor);
      return {
        raw: joined,
        areaId: world.areaOf[l].id,
        joined: p.count(joined),
        after6: p.rate(Math.round((joined * r.after6) / 100), joined),
        after12: p.rate(Math.round((joined * r.after12) / 100), joined),
      };
    });
  const joined = sumOf(rows.map((r) => r.raw));
  const kept = (k: "after6" | "after12") =>
    sumOf(
      leaves.map((l) =>
        Math.round((Math.round(RETENTION[l].joined * factor) * RETENTION[l][k]) / 100),
      ),
    );
  return {
    cohort: COHORT,
    rows: rows.map(({ raw: _raw, ...row }) => row),
    all: {
      joined: p.count(joined),
      after6: p.rate(kept("after6"), joined),
      after12: p.rate(kept("after12"), joined),
    },
  };
}

function view(
  caller: Caller,
  query: ParticipationQuery,
  scopeLeaves: (scope?: string) => readonly LeafSlot[],
): ParticipationView {
  const { world } = caller;
  const p = privacyFor(world.profile);
  const floor = Math.max(world.profile.minCount, 6);
  const period = query.period ?? "30d";
  if (!(period in PERIODS))
    throw new ApiError("invalid_argument", "Unknown period.", [
      { field: "period", message: "30d, term or year" },
    ]);
  if (query.sport && !SPORTS.has(query.sport))
    throw new ApiError("invalid_argument", "Unknown sport.", [
      { field: "sport", message: "Unknown sport" },
    ]);
  if (query.age && !BANDS.has(query.age))
    throw new ApiError("invalid_argument", "Unknown age band.", [
      { field: "age", message: "Unknown age band" },
    ]);
  if (query.gender && query.gender !== "girls" && query.gender !== "boys")
    throw new ApiError("invalid_argument", "Unknown gender.", [
      { field: "gender", message: "girls or boys" },
    ]);
  if (query.reportsThrough && !(query.reportsThrough in CHANNEL_SHARE))
    throw new ApiError("invalid_argument", "Unknown channel.", [
      { field: "reportsThrough", message: "Unknown channel" },
    ]);
  // Checked first: a place outside reach answers the same as one that does not exist.
  scopeLeaves(query.scope);

  const asked: ParticipationFilters = {
    ...(query.sport ? { sport: query.sport } : {}),
    ...(query.scope ? { scope: query.scope } : {}),
    ...(query.reportsThrough ? { reportsThrough: query.reportsThrough } : {}),
    ...(query.gender ? { gender: query.gender } : {}),
    ...(query.age ? { age: query.age } : {}),
  };
  const sizeFor = (f: ParticipationFilters) => sizeOf(pick(cellsFor(scopeLeaves(f.scope)), f));

  // Filters go on in a fixed order; the first that would show a small group stops the rest.
  let applied: ParticipationFilters = {};
  let refused: ParticipationRefusal | null = null;
  for (const key of PARTICIPATION_FILTERS) {
    if (asked[key] === undefined) continue;
    const next = { ...applied, [key]: asked[key] };
    const n = sizeFor(next);
    if (n > 0 && n < floor) {
      const priority: ParticipationFilterKey[] = [
        "age",
        "scope",
        "gender",
        "sport",
        "reportsThrough",
      ];
      const widen: { filter: ParticipationFilterKey; value: string | null }[] = [];
      for (const filter of priority) {
        if (asked[filter] === undefined || widen.length === 2) continue;
        const rest = { ...asked };
        delete rest[filter];
        let value: string | null = null;
        if (filter === "scope") {
          // An area widens to its office; an office is cleared.
          const office = world.profile.organisation.offices.find((o) =>
            o.areaIds.includes(asked.scope!),
          );
          value = office && office.id !== asked.scope ? office.id : null;
          if (value) rest.scope = value;
        }
        if (sizeFor(rest) >= floor) widen.push({ filter, value });
      }
      refused = { reason: "group_too_small", asked, widen };
      break;
    }
    applied = next;
  }

  const leaves = scopeLeaves(applied.scope);
  const cells = cellsFor(leaves);
  const group = pick(cells, applied);
  const size = sizeOf(group);
  const f = figuresOf(leaves);
  const periodFactor = PERIOD_FACTOR[period];
  const girlsN = sizeOf(pick(cells, { ...applied, gender: "girls" }));
  const boysN = sizeOf(pick(cells, { ...applied, gender: "boys" }));

  const growth = Math.round((NATIONAL / ACTIVE_BY_MONTH[11]!.n - 1) * 1000) / 10;
  const girlNow = girlsN / Math.max(1, girlsN + boysN);
  const trend = ACTIVE_BY_MONTH.map(({ month, n }, i) => {
    const last = i === ACTIVE_BY_MONTH.length - 1;
    const all = last ? size : Math.round((n * size) / NATIONAL);
    const start = GIRLS_SHARE_START;
    const nationalGirls = start + ((0.39 - start) * i) / (ACTIVE_BY_MONTH.length - 1);
    const girls =
      applied.gender === "boys"
        ? null
        : applied.gender === "girls"
          ? all
          : last
            ? girlsN
            : Math.round(all * nationalGirls * (girlNow / 0.39));
    return { month, all: p.count(all), girls: girls === null ? null : p.count(girls) };
  });

  const scopeAthletes = f.athletes;
  const bySportAge = tableOf(p, leaves, applied, group);
  const girlsShare = {
    national: p.rate(f.girls, f.athletes),
    bySport: PARTICIPATION_SPORTS.map((s, i) => {
      const total = sumOf(cells.all[i]!);
      const girls = sumOf(cells.girls[i]!);
      return { sport: s as SportKey, rate: p.rate(girls, total), raw: total ? girls / total : 0 };
    })
      .sort((a, b) => b.raw - a.raw)
      .map(({ sport, rate }) => ({ sport, share: rate as Rate })),
  };
  const retentionView = retention(p, world, leaves, scopeAthletes ? size / scopeAthletes : 0);
  const cohortKept = retentionView.all;

  return {
    period: { key: period, ...PERIODS[period] },
    asOf: { at: world.workedOutAt, lateAcademies: 0 },
    applied,
    refused,
    place: { academies: f.academies, athletes: p.count(f.athletes) },
    kpis: {
      active: p.count(size),
      activeChange: size >= world.profile.rateBase ? { pct: growth, since: COHORT } : null,
      girls: applied.gender
        ? null
        : { count: p.count(girlsN), share: p.rate(girlsN, girlsN + boysN), boys: p.count(boysN) },
      newRegistrations: p.count(
        Math.round(NEW_REGISTRATIONS_30D * periodFactor * (size / NATIONAL)),
      ),
      retention12: { rate: cohortKept.after12, cohort: COHORT },
      attendance: p.rate(Math.round((size * ATTENDANCE_PCT) / 100), size),
    },
    bySportAge,
    girlsShare,
    trend,
    retention: retentionView,
    can: { export: caller.official.can.exportReports },
  };
}

export function participationFixture(rt: FixtureRuntime): ParticipationApi {
  return {
    getParticipation: (query = {}) =>
      rt.read("getParticipation", () => {
        const caller = rt.caller("participation");
        return view(caller, query, (scope) => rt.leavesFor(caller, scope));
      }),

    getPathway: ({ sport = "swimming" } = {}) =>
      rt.read("getPathway", () => {
        const caller = rt.caller("participation");
        if (sport !== "swimming")
          throw new ApiError("failed_precondition", "This sport has no pathway.", [], "no_pathway");
        return pathway(caller);
      }),
  };
}

/** The swimming pathway (board CcPathway): counts at each stage, the coaches and the nominations. */
export function pathway(caller: Caller): PathwayView {
  const { world, official } = caller;
  const p = privacyFor(world.profile);
  const refs = world.def.refs;
  const reach = figuresOf(official.leaves).athletes / NATIONAL;
  const whole = official.leaves.length === 7;
  const scale = (n: number) => Math.round(n * reach);
  const swimmers = scale(3150);
  const named = world.academies.filter(
    (a) => a.sports.includes("swimming") && official.leaves.includes(a.leaf),
  );
  const nomination = (
    serial: string,
    athlete: string,
    academy: "elite" | "dunes",
    band: AgeBand,
    consent: string,
    registered: string | null,
  ) => ({
    id: `${refs.nomination}-2026-${serial}`,
    athleteRef: `ATH-•••• ${athlete}`,
    academy: world.academyRef(academy),
    ageBand: band,
    consent: { on: consent },
    registration: registered
      ? { status: "registered" as const, on: registered }
      : { status: "waiting" as const },
  });
  const all = [
    nomination("0412", "2290", "elite", "12_15", "2026-11-03", "2026-11-04"),
    nomination("0415", "0718", "elite", "12_15", "2026-11-03", "2026-11-04"),
    nomination("0421", "5503", "dunes", "8_11", "2026-11-06", "2026-11-09"),
    nomination("0430", "3361", "dunes", "12_15", "2026-11-10", null),
  ];
  const items = all.filter((n) => named.some((a) => a.id === n.academy.id));
  const squads = p.table([
    [120, 214, 76],
    [20, 52, 24],
    [3, 13, 6],
  ]);
  const flat = squads.flat();
  const stages = [
    {
      stage: "academy" as const,
      swimmers: p.count(swimmers),
      next: p.rate(Math.round(swimmers * 0.13), swimmers),
    },
    {
      stage: "academy_squad" as const,
      swimmers: p.count(scale(410)),
      next: p.rate(Math.round(scale(410) * 0.23), scale(410)),
    },
    {
      stage: "regional_squad" as const,
      swimmers: p.count(scale(96)),
      next: p.rate(Math.round(scale(96) * 0.23), scale(96)),
    },
    { stage: "national_squad" as const, swimmers: p.count(scale(22)), next: null },
  ];
  return {
    sport: "swimming",
    federation: world.def.access.outside.organisation,
    registrationUrl: world.def.pathwayRegistrationUrl,
    period: PERIODS["30d"],
    asOf: { at: world.workedOutAt, lateAcademies: 0 },
    kpis: {
      academies: { n: whole ? 38 : named.length, of: figuresOf(official.leaves).academies },
      swimmers: p.count(swimmers),
      swimmersChange: { pct: 6 },
      coaches: { n: whole ? 212 : scale(212), academies: whole ? 38 : named.length },
      licensedCoaches: { n: whole ? 185 : scale(185), pct: 87 },
      nominated: { n: whole ? 12 : items.length, allWithConsent: true },
    },
    stages,
    squadBands: ["8_11", "12_15", "16_17"],
    squads: [
      { stage: "academy_squad", cells: squads[0]!, total: p.count(410) },
      { stage: "regional_squad", cells: squads[1]!, total: p.count(96) },
      { stage: "national_squad", cells: squads[2]!, total: p.count(22) },
    ],
    squadSuppression: {
      underFloor: flat.filter((c) => c.kind === "suppressed" && c.reason === "floor").length,
      secondary: flat.filter((c) => c.kind === "suppressed" && c.reason === "secondary").length,
    },
    coachLevels: {
      total: 212,
      levels: [
        { level: "level_3", n: 18, pct: 8 },
        { level: "level_2", n: 64, pct: 30 },
        { level: "level_1", n: 103, pct: 49 },
        { level: "none", n: 27, pct: 13 },
      ],
      standards: { meeting: 31, of: 38, count: 9 },
      per100: 6.7,
    },
    academies: {
      items: named.map((a) => ({
        academy: { id: a.id, name: a.name },
        areaId: a.areaId,
        place: a.place,
        athletes: a.sports.length === 1 && a.athletes !== null ? p.count(a.athletes) : null,
        nominations: a.key === "elite" ? "sent" : a.key === "dunes" ? "held" : "none",
        held: a.key === "dunes" ? 1 : undefined,
      })),
      more: whole ? { total: 35, sent: 4, none: 31 } : null,
    },
    nominations: { total: whole ? 12 : items.length, items, heldAtAcademy: 1 },
  };
}
