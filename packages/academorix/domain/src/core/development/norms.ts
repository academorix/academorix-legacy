/**
 * Norms — where a result sits against peers of the same age and gender.
 *
 * The reference table is coded (versioned, identical for every tenant) and generated from
 * a per-test model: a median that moves with age and gender, and a spread. A result's
 * percentile interpolates between the P10 / P25 / P50 / P75 / P90 anchors. Percentiles are
 * always "performance" percentiles: 90 means better than 90% of peers, whichever direction
 * the test runs (a faster sprint and a higher jump both score high).
 */
import type { Gender } from "../people/people";
import { PERFORMANCE_TESTS, roundTestValue, type PerformanceTestKey } from "./performance-tests";

export const NORM_SOURCE = "Academorix reference norms v1 (illustrative youth values)";
export const NORM_MIN_AGE = 7;
export const NORM_MAX_AGE = 18;

export interface NormRow {
  testKey: PerformanceTestKey;
  gender: Gender;
  age: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
}

interface NormModel {
  median: (age: number, gender: Gender) => number;
  /** One standard deviation, in the test's unit. */
  sd: (age: number, gender: Gender, median: number) => number;
}

const y = (age: number) => age - 8;
const teen = (age: number) => Math.max(0, age - 12);

const NORM_MODELS: Record<PerformanceTestKey, NormModel> = {
  sprint_20m: {
    median: (a, g) => 4.35 - 0.09 * y(a) + (g === "female" ? 0.12 + 0.02 * teen(a) : 0),
    sd: () => 0.22,
  },
  agility_505: {
    median: (a, g) => 3.05 - 0.05 * y(a) + (g === "female" ? 0.12 : 0),
    sd: () => 0.15,
  },
  yoyo_ir1: {
    median: (a, g) => (400 + 110 * y(a)) * (g === "female" ? 0.72 : 1),
    sd: (_a, _g, m) => 0.25 * m,
  },
  vertical_jump: {
    median: (a, g) => (g === "female" ? 20 + 1.6 * y(a) : 22 + 2.6 * y(a)),
    sd: (a) => 4.5 + 0.2 * y(a),
  },
  lane_agility: {
    median: (a, g) => 14.2 - 0.25 * y(a) + (g === "female" ? 0.8 : 0),
    sd: () => 0.9,
  },
  spider_drill: {
    median: (a, g) => 22 - 0.5 * y(a) + (g === "female" ? 1.2 : 0),
    sd: () => 1.6,
  },
  serve_speed: {
    median: (a, g) => (80 + 9 * y(a)) * (g === "female" ? 0.85 : 1),
    sd: () => 12,
  },
  sit_and_reach: {
    median: (a, g) => (g === "female" ? 25 + 0.4 * y(a) : 20 + 0.3 * y(a)),
    sd: () => 6,
  },
  swim_50_free: {
    median: (a, g) => 52 - 2.4 * y(a) + (g === "female" ? 0.6 * teen(a) : 0),
    sd: (_a, _g, m) => 0.09 * m,
  },
  swim_50_back: {
    median: (a, g) => (52 - 2.4 * y(a) + (g === "female" ? 0.6 * teen(a) : 0)) * 1.13,
    sd: (_a, _g, m) => 0.09 * m,
  },
  swim_50_breast: {
    median: (a, g) => (52 - 2.4 * y(a) + (g === "female" ? 0.6 * teen(a) : 0)) * 1.25,
    sd: (_a, _g, m) => 0.09 * m,
  },
  swim_50_fly: {
    median: (a, g) => (52 - 2.4 * y(a) + (g === "female" ? 0.6 * teen(a) : 0)) * 1.1,
    sd: (_a, _g, m) => 0.1 * m,
  },
  swim_100_free: {
    median: (a, g) => (52 - 2.4 * y(a) + (g === "female" ? 0.6 * teen(a) : 0)) * 2.2,
    sd: (_a, _g, m) => 0.09 * m,
  },
};

/** z-scores of the percentile anchors. */
const Z = { p10: -1.2816, p25: -0.6745, p75: 0.6745, p90: 1.2816 } as const;

/**
 * An academy's own norm rows (tenant-editable), keyed by `normKey`. A row present here
 * replaces the coded reference row for that test, gender and age; the rest stay coded.
 */
export type NormOverrides = ReadonlyMap<string, NormRow>;

export const normKey = (testKey: string, gender: Gender, age: number) =>
  `${testKey}:${gender}:${age}`;

/** Indexes an academy's saved tables (rows by test key) for `normFor` / `rateAgainstNorm`. */
export function normOverrides(
  tables: Readonly<Record<string, readonly NormRow[]>> | null | undefined,
): NormOverrides {
  const m = new Map<string, NormRow>();
  for (const rows of Object.values(tables ?? {}))
    for (const r of rows) m.set(normKey(r.testKey, r.gender, r.age), r);
  return m;
}

/** The norm row for a test at an age (clamped to 7–18) and gender — the academy's own when set. */
export function normFor(
  testKey: PerformanceTestKey,
  gender: Gender,
  age: number,
  overrides?: NormOverrides,
): NormRow {
  const test = PERFORMANCE_TESTS[testKey];
  const a = Math.min(NORM_MAX_AGE, Math.max(NORM_MIN_AGE, Math.floor(age)));
  const own = overrides?.get(normKey(testKey, gender, a));
  if (own) return own;
  const model = NORM_MODELS[testKey];
  const median = model.median(a, gender);
  const sd = model.sd(a, gender, median);
  // Better = lower for times, so the P90 performer has the *smallest* value.
  const dir = test.lowerIsBetter ? -1 : 1;
  const at = (z: number) => roundTestValue(test, median + dir * z * sd);
  return {
    testKey,
    gender,
    age: a,
    p10: at(Z.p10),
    p25: at(Z.p25),
    p50: roundTestValue(test, median),
    p75: at(Z.p75),
    p90: at(Z.p90),
  };
}

/** The whole reference table for one test (every age × both genders). */
export function normTable(testKey: PerformanceTestKey, overrides?: NormOverrides): NormRow[] {
  const out: NormRow[] = [];
  for (let age = NORM_MIN_AGE; age <= NORM_MAX_AGE; age++)
    for (const gender of ["male", "female"] as const)
      out.push(normFor(testKey, gender, age, overrides));
  return out;
}

/**
 * Why an academy's norm rows for one test can't be saved, or null. Every row is this test, a
 * known gender and an age in 7–18 (once each), with positive anchors that strictly improve
 * from P10 to P90 in the test's direction (times get smaller, distances get bigger).
 */
export function validateNormRows(
  testKey: PerformanceTestKey,
  rows: readonly NormRow[],
): string | null {
  const test = PERFORMANCE_TESTS[testKey];
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.testKey !== testKey) return "Every row must belong to this test";
    if (r.gender !== "male" && r.gender !== "female") return "Pick boys or girls for every row";
    if (!Number.isInteger(r.age) || r.age < NORM_MIN_AGE || r.age > NORM_MAX_AGE)
      return `Ages run from ${NORM_MIN_AGE} to ${NORM_MAX_AGE}`;
    const at = `${r.gender === "female" ? "Girls" : "Boys"}, age ${r.age}`;
    const k = normKey(testKey, r.gender, r.age);
    if (seen.has(k)) return `${at} appears twice`;
    seen.add(k);
    const anchors = [r.p10, r.p25, r.p50, r.p75, r.p90];
    if (anchors.some((v) => !Number.isFinite(v) || v <= 0))
      return `${at}: every value must be a positive number`;
    for (let i = 1; i < anchors.length; i++) {
      const prev = anchors[i - 1]!;
      const cur = anchors[i]!;
      if (test.lowerIsBetter ? cur >= prev : cur <= prev)
        return test.lowerIsBetter
          ? `${at}: values must get smaller from P10 to P90`
          : `${at}: values must get bigger from P10 to P90`;
    }
  }
  return null;
}

/**
 * The performance percentile (1–99) of a value against a norm row. Linear between the
 * anchors, extrapolated past P10 / P90 along the outer segment, clamped to 1–99.
 */
export function percentileFor(row: NormRow, value: number): number {
  const test = PERFORMANCE_TESTS[row.testKey];
  // Map to "higher is better" so the anchor sequence always increases.
  const s = (v: number) => (test.lowerIsBetter ? -v : v);
  const anchors: [number, number][] = [
    [10, s(row.p10)],
    [25, s(row.p25)],
    [50, s(row.p50)],
    [75, s(row.p75)],
    [90, s(row.p90)],
  ];
  const v = s(value);
  let i = 0;
  while (i < anchors.length - 2 && v > anchors[i + 1]![1]) i++;
  const [p0, v0] = anchors[i]!;
  const [p1, v1] = anchors[i + 1]!;
  const p = v1 === v0 ? p0 : p0 + ((v - v0) / (v1 - v0)) * (p1 - p0);
  return Math.max(1, Math.min(99, Math.round(p)));
}

export type NormBand = "excellent" | "above" | "average" | "below" | "well_below";

export const NORM_BAND_LABEL: Readonly<Record<NormBand, string>> = {
  excellent: "Excellent",
  above: "Above average",
  average: "Average",
  below: "Below average",
  well_below: "Needs work",
};

export function normBand(percentile: number): NormBand {
  if (percentile >= 90) return "excellent";
  if (percentile >= 75) return "above";
  if (percentile >= 25) return "average";
  if (percentile >= 10) return "below";
  return "well_below";
}

export interface NormResult {
  percentile: number;
  band: NormBand;
  row: NormRow;
}

/** Percentile + band for one result, or null when the age is unknown. */
export function rateAgainstNorm(
  testKey: PerformanceTestKey,
  gender: Gender,
  age: number | null,
  value: number,
  overrides?: NormOverrides,
): NormResult | null {
  if (age === null || !Number.isFinite(age)) return null;
  const row = normFor(testKey, gender, age, overrides);
  const percentile = percentileFor(row, value);
  return { percentile, band: normBand(percentile), row };
}
