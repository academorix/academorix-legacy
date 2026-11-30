import type { BandMix, FindingSeverity, SportKey } from "../../contracts/common";
import { LEAF_OFFICE, LEAVES, OFFICES, type LeafSlot, type OfficeSlot } from "./base";

/*
 * The national figures of the sample world (board CcWorld), kept per office slot so an official
 * whose reach is one office receives that office's figures and nothing else. The three offices add up
 * to the board's national totals; the per-office split is the fixture's own (the board gives the
 * split only for academies, athletes and median score). The split of inspections follows the
 * visits listed in ./inspections-data.ts, and the split of cases the cases in ./cases-data.ts.
 */

export interface OfficeFigures {
  academies: number;
  licensed: number;
  withConditions: number;
  expiringIn30Days: number;
  lapsed: number;
  pausedOrSuspended: number;
  applicants: number;
  scored: number;
  provisional: number;
  bands: { meets: number; improving: number; below: number };
  belowByGate: number;
  moved: { up: number; down: number };
  median: number;
  /** Scored academies in ten-point bins from 30 to 100. */
  histogram: readonly number[];
  athletes: number;
  girls: number;
  ages: { u8: number; "8_11": number; "12_15": number; "16_17": number };
  /** Athletes of the six largest sports, then every other sport together. */
  sports: Record<
    "football" | "swimming" | "karate" | "tennis" | "gymnastics" | "basketball",
    number
  > & {
    rest: number;
  };
  staff: { of: number; verified: number; expiringSoon: number };
  live: { reportingAcademies: number; sessionsNow: number; athletesNow: number };
  ratio: { within: number; sessions: number };
  incidents: {
    injury: number;
    illness: number;
    behaviour: number;
    nearMiss: number;
    signedOff: number;
  };
  concerns30Days: number;
  triage: { onTime: number; of: number };
  /** A triage that is past its time at the sample world's "now". */
  triageOverdueNow: number;
  referrals: number;
  withLead: number;
  /** Staff working with children whose safeguarding training is in date (of `staff.of`). */
  trained: number;
  emergencyAlertsToday: number;
  inspections: { thisMonth: number; done: number; today: number; unannounced: number };
  findings: Record<FindingSeverity, number> & { academies: number };
  correctiveOverdue: number;
  cases: {
    notice: number;
    warning: number;
    fineReference: number;
    measure: number;
    appeals: number;
    /** Closed since 1 January of the sample year. */
    closedThisYear: number;
  };
  alerts: { serious: number; warning: number; info: number };
  /** Licences expiring by 21 Nov, 28 Nov, 5 Dec and 14 Dec. */
  expiringBuckets: readonly [number, number, number, number];
  evidenceWaiting: number;
}

export const OFFICE_FIGURES: Record<OfficeSlot, OfficeFigures> = {
  a: {
    academies: 61,
    licensed: 57,
    withConditions: 2,
    expiringIn30Days: 2,
    lapsed: 1,
    pausedOrSuspended: 1,
    applicants: 2,
    scored: 52,
    provisional: 6,
    bands: { meets: 36, improving: 11, below: 5 },
    belowByGate: 2,
    moved: { up: 1, down: 1 },
    median: 74,
    histogram: [1, 2, 4, 8, 20, 13, 4],
    athletes: 5480,
    girls: 2110,
    ages: { u8: 1220, "8_11": 2080, "12_15": 1600, "16_17": 580 },
    sports: {
      football: 2390,
      swimming: 880,
      karate: 470,
      tennis: 350,
      gymnastics: 330,
      basketball: 300,
      rest: 760,
    },
    staff: { of: 334, verified: 306, expiringSoon: 14 },
    live: { reportingAcademies: 14, sessionsNow: 21, athletesNow: 262 },
    ratio: { within: 2492, sessions: 2540 },
    incidents: { injury: 26, illness: 6, behaviour: 3, nearMiss: 2, signedOff: 34 },
    concerns30Days: 5,
    triage: { onTime: 69, of: 72 },
    triageOverdueNow: 0,
    referrals: 1,
    withLead: 59,
    trained: 297,
    emergencyAlertsToday: 2,
    inspections: { thisMonth: 4, done: 2, today: 0, unannounced: 1 },
    findings: { critical: 1, major: 5, minor: 12, academies: 11 },
    correctiveOverdue: 1,
    cases: { notice: 2, warning: 1, fineReference: 1, measure: 1, appeals: 1, closedThisYear: 9 },
    alerts: { serious: 1, warning: 4, info: 3 },
    expiringBuckets: [1, 0, 0, 1],
    evidenceWaiting: 11,
  },
  b: {
    academies: 82,
    licensed: 78,
    withConditions: 2,
    expiringIn30Days: 4,
    lapsed: 1,
    pausedOrSuspended: 0,
    applicants: 3,
    scored: 70,
    provisional: 9,
    bands: { meets: 52, improving: 13, below: 5 },
    belowByGate: 1,
    moved: { up: 2, down: 1 },
    median: 77,
    histogram: [1, 3, 4, 9, 27, 20, 6],
    athletes: 7610,
    girls: 3044,
    ages: { u8: 1700, "8_11": 2880, "12_15": 2230, "16_17": 800 },
    sports: {
      football: 2830,
      swimming: 1420,
      karate: 520,
      tennis: 720,
      gymnastics: 640,
      basketball: 430,
      rest: 1050,
    },
    staff: { of: 465, verified: 432, expiringSoon: 20 },
    live: { reportingAcademies: 34, sessionsNow: 53, athletesNow: 648 },
    ratio: { within: 6071, sessions: 6170 },
    incidents: { injury: 37, illness: 9, behaviour: 5, nearMiss: 2, signedOff: 49 },
    concerns30Days: 8,
    triage: { onTime: 84, of: 88 },
    triageOverdueNow: 0,
    referrals: 1,
    withLead: 81,
    trained: 423,
    emergencyAlertsToday: 0,
    inspections: { thisMonth: 15, done: 11, today: 3, unannounced: 3 },
    findings: { critical: 0, major: 6, minor: 18, academies: 15 },
    correctiveOverdue: 1,
    cases: { notice: 2, warning: 1, fineReference: 1, measure: 0, appeals: 0, closedThisYear: 12 },
    alerts: { serious: 1, warning: 5, info: 2 },
    expiringBuckets: [1, 2, 0, 1],
    evidenceWaiting: 15,
  },
  c: {
    academies: 71,
    licensed: 66,
    withConditions: 2,
    expiringIn30Days: 3,
    lapsed: 2,
    pausedOrSuspended: 1,
    applicants: 2,
    scored: 56,
    provisional: 8,
    bands: { meets: 33, improving: 17, below: 6 },
    belowByGate: 2,
    moved: { up: 1, down: 1 },
    median: 71,
    histogram: [1, 3, 6, 12, 20, 12, 2],
    athletes: 5370,
    girls: 2045,
    ages: { u8: 1200, "8_11": 2020, "12_15": 1580, "16_17": 570 },
    sports: {
      football: 2020,
      swimming: 850,
      karate: 470,
      tennis: 310,
      gymnastics: 320,
      basketball: 390,
      rest: 1010,
    },
    staff: { of: 327, verified: 293, expiringSoon: 14 },
    live: { reportingAcademies: 15, sessionsNow: 22, athletesNow: 270 },
    ratio: { within: 2606, sessions: 2710 },
    incidents: { injury: 25, illness: 6, behaviour: 3, nearMiss: 2, signedOff: 32 },
    concerns30Days: 4,
    triage: { onTime: 46, of: 52 },
    triageOverdueNow: 1,
    referrals: 1,
    withLead: 67,
    trained: 271,
    emergencyAlertsToday: 0,
    inspections: { thisMonth: 4, done: 1, today: 1, unannounced: 1 },
    findings: { critical: 1, major: 6, minor: 12, academies: 12 },
    correctiveOverdue: 6,
    cases: { notice: 2, warning: 2, fineReference: 0, measure: 1, appeals: 0, closedThisYear: 10 },
    alerts: { serious: 2, warning: 4, info: 1 },
    expiringBuckets: [0, 1, 1, 1],
    evidenceWaiting: 11,
  },
};

/** The national median is not the mean of the offices' medians: the board gives it as 74. */
export const NATIONAL_MEDIAN = 74;

/**
 * Academies, athletes and the band mix of each smallest area, for the map's clusters. The mix
 * counts scored and provisional academies only (applicants and lapsed licences have no band), so
 * it adds up to the bands the same screens show.
 */
export const LEAF_CLUSTERS: Record<
  LeafSlot,
  { academies: number; athletes: number; bands: BandMix }
> = {
  b1: {
    academies: 82,
    athletes: 7610,
    bands: { meets: 52, improving: 13, below: 5, provisional: 9 },
  },
  a1: {
    academies: 61,
    athletes: 5480,
    bands: { meets: 36, improving: 11, below: 5, provisional: 6 },
  },
  c1: {
    academies: 34,
    athletes: 2630,
    bands: { meets: 16, improving: 8, below: 3, provisional: 4 },
  },
  c4: { academies: 12, athletes: 940, bands: { meets: 6, improving: 3, below: 1, provisional: 1 } },
  c2: { academies: 11, athletes: 690, bands: { meets: 5, improving: 3, below: 1, provisional: 1 } },
  c5: { academies: 8, athletes: 610, bands: { meets: 4, improving: 2, below: 0, provisional: 1 } },
  c3: { academies: 6, athletes: 500, bands: { meets: 2, improving: 1, below: 1, provisional: 1 } },
};

/** Academies whose report did not arrive last night, per smallest area (three in all). */
export const LATE_BY_LEAF: Partial<Record<LeafSlot, number>> = { a1: 1, b1: 1, c5: 1 };

export const TOP_SPORTS: readonly SportKey[] = [
  "football",
  "swimming",
  "karate",
  "tennis",
  "gymnastics",
  "basketball",
];

/** How many sports sit in the "more sports" row (athletics, volleyball, padel, handball, other). */
export const MORE_SPORTS = 5;

/** Median score by month, Dec 2025 to Nov 2026. Pack version 3 came into force on 1 Sep 2026. */
export const MEDIAN_TREND: readonly { month: string; median: number; packChange?: string }[] = [
  { month: "2025-12-01", median: 68 },
  { month: "2026-01-01", median: 69 },
  { month: "2026-02-01", median: 69 },
  { month: "2026-03-01", median: 70 },
  { month: "2026-04-01", median: 71 },
  { month: "2026-05-01", median: 71 },
  { month: "2026-06-01", median: 72 },
  { month: "2026-07-01", median: 72 },
  { month: "2026-08-01", median: 73 },
  { month: "2026-09-01", median: 73, packChange: "3" },
  { month: "2026-10-01", median: 74 },
  { month: "2026-11-01", median: 74 },
];

/** Incident totals for the longer periods (the board gives the 30 days only). */
export const INCIDENT_PERIOD_FACTOR = { "30d": 1, term: 2.4, year: 8 } as const;

function add<T>(a: T, b: T): T {
  if (typeof a === "number") return ((a as number) + (b as number)) as T;
  if (Array.isArray(a)) return a.map((v, i) => add(v, (b as unknown as unknown[])[i])) as T;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(a as object))
    out[k] = add((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]);
  return out as T;
}

/** Every number in a figures object, as a flat list of paths. */
function paths(value: unknown, at: string[] = []): string[][] {
  if (typeof value === "number") return [at];
  if (Array.isArray(value)) return value.flatMap((v, i) => paths(v, [...at, String(i)]));
  return Object.entries(value as object).flatMap(([k, v]) => paths(v, [...at, k]));
}
const read = (o: unknown, path: string[]) =>
  path.reduce<unknown>((v, k) => (v as Record<string, unknown>)[k], o) as number;
function write(o: unknown, path: string[], n: number) {
  const last = path[path.length - 1]!;
  const parent = path.slice(0, -1).reduce<unknown>((v, k) => (v as Record<string, unknown>)[k], o);
  (parent as Record<string, number>)[last] = n;
}

/**
 * An office's figures shared out over its smallest areas, by each area's share of the office's
 * academies. Largest remainder, so the areas always add up to the office exactly.
 */
function shareOut(office: OfficeSlot): Record<string, OfficeFigures> {
  const leaves = LEAVES.filter((l) => LEAF_OFFICE[l] === office);
  const total = OFFICE_FIGURES[office];
  const out: Record<string, OfficeFigures> = {};
  for (const l of leaves) out[l] = JSON.parse(JSON.stringify(total)) as OfficeFigures;
  for (const path of paths(total)) {
    const n = read(total, path);
    const exact = leaves.map((l) => (n * LEAF_CLUSTERS[l].academies) / total.academies);
    const floor = exact.map(Math.floor);
    let left = n - floor.reduce((a, b) => a + b, 0);
    const order = exact.map((e, i) => [e - floor[i]!, i] as const).sort((x, y) => y[0] - x[0]);
    for (const [, i] of order) {
      if (left <= 0) break;
      floor[i]! += 1;
      left -= 1;
    }
    leaves.forEach((l, i) => write(out[l], path, floor[i]!));
  }
  for (const l of leaves) {
    const f = out[l]!;
    f.median = total.median;
    // Each number was shared out by itself, so parts that must add up are fitted again: the
    // board's own academies, athletes and band mix per smallest area lead, the rest follow.
    const fit = (parts: Record<string, number>, sum: number) => {
      const keys = Object.keys(parts);
      const before = keys.reduce((n, key) => n + parts[key]!, 0) || 1;
      let used = 0;
      keys.forEach((key, i) => {
        parts[key] =
          i === keys.length - 1
            ? Math.max(0, sum - used)
            : Math.round((parts[key]! * sum) / before);
        used += parts[key]!;
      });
    };
    const cluster = LEAF_CLUSTERS[l];
    f.academies = cluster.academies;
    f.bands = {
      meets: cluster.bands.meets,
      improving: cluster.bands.improving,
      below: cluster.bands.below,
    };
    f.provisional = cluster.bands.provisional;
    f.scored = f.bands.meets + f.bands.improving + f.bands.below;
    f.belowByGate = Math.min(f.belowByGate, f.bands.below);
    const bins: Record<string, number> = Object.fromEntries(
      f.histogram.map((n, i) => [String(i), n]),
    );
    fit(bins, f.scored);
    f.histogram = Object.values(bins);
    const k = cluster.athletes / Math.max(1, f.athletes);
    f.athletes = cluster.athletes;
    f.girls = Math.round(f.girls * k);
    fit(f.ages, f.athletes);
    fit(f.sports, f.athletes);
  }
  return out;
}

const LEAF_FIGURES = Object.assign({}, ...OFFICES.map(shareOut)) as Record<LeafSlot, OfficeFigures>;

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/**
 * The pieces `figuresOf` adds up: a whole office is one piece (the board's own figures), a part of
 * an office is one piece per smallest area. A piece with a `leaf` is that one area's own figures.
 */
export function figureParts(
  leaves: readonly LeafSlot[],
): { figures: OfficeFigures; leaf: LeafSlot | null }[] {
  const parts: { figures: OfficeFigures; leaf: LeafSlot | null }[] = [];
  for (const o of OFFICES) {
    const own = LEAVES.filter((l) => LEAF_OFFICE[l] === o);
    const mine = own.filter((l) => leaves.includes(l));
    if (mine.length === own.length) parts.push({ figures: OFFICE_FIGURES[o], leaf: null });
    else parts.push(...mine.map((l) => ({ figures: LEAF_FIGURES[l], leaf: l })));
  }
  return parts;
}

/**
 * The figures of a set of smallest areas together. A whole office is taken from the office's own
 * figures (the board's numbers, exactly); only a part of an office uses the shared-out figures.
 */
export function figuresOf(leaves: readonly LeafSlot[]): OfficeFigures {
  const parts = figureParts(leaves).map((p) => p.figures);
  const [first, ...rest] = parts;
  if (!first) throw new Error("no area in view");
  return { ...rest.reduce((sum, f) => add(sum, f), first), median: medianOf(leaves) };
}

/** The median score of a set of areas: the board's own figure where it gives one, else pooled. */
export function medianOf(leaves: readonly LeafSlot[]): number {
  if (sameSet(leaves, LEAVES)) return NATIONAL_MEDIAN;
  for (const o of OFFICES) {
    const own = LEAVES.filter((l) => LEAF_OFFICE[l] === o);
    if (own.every((l) => leaves.includes(l)) && leaves.every((l) => own.includes(l)))
      return OFFICE_FIGURES[o].median;
  }
  const pooled = leaves
    .map((l) => LEAF_FIGURES[l].histogram)
    .reduce((a, b) => a.map((v, i) => v + b[i]!));
  const half = pooled.reduce((a, b) => a + b, 0) / 2;
  let seen = 0;
  for (let i = 0; i < pooled.length; i += 1) {
    const n = pooled[i]!;
    if (n > 0 && seen + n >= half) return Math.round(30 + i * 10 + ((half - seen) / n) * 10);
    seen += n;
  }
  return NATIONAL_MEDIAN;
}

/** The figures of one whole office (for the "by office" blocks). */
export function officeFigures(office: OfficeSlot): OfficeFigures {
  return OFFICE_FIGURES[office];
}

/**
 * Runs a call with the academies approved in the demo counted like the sample world's own: each
 * adds one academy, one licensed academy and one provisional one (it has no score yet) to its
 * smallest area, its office and the map's clusters. The tables above are the sample world's and are
 * module-wide, so the numbers are raised for the length of the call and put back after it, and the
 * answer is copied before they are (a nested object of the tables must not change under it). With
 * nothing approved this only calls `run`.
 */
export function withApprovedFigures<T>(approved: readonly LeafSlot[], run: () => T): T {
  if (!approved.length) return run();
  const raise = (by: 1 | -1) => {
    for (const leaf of approved) {
      const office = OFFICE_FIGURES[LEAF_OFFICE[leaf]];
      const part = LEAF_FIGURES[leaf];
      const cluster = LEAF_CLUSTERS[leaf];
      for (const f of [office, part]) {
        f.academies += by;
        f.licensed += by;
        f.provisional += by;
      }
      cluster.academies += by;
      cluster.bands.provisional += by;
    }
  };
  raise(1);
  try {
    const out = run();
    return out === undefined ? out : (JSON.parse(JSON.stringify(out)) as T);
  } finally {
    raise(-1);
  }
}
