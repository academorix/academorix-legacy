/**
 * Performance tests — the test catalogue and the battery each sport runs per age.
 *
 * Tests are versioned code (like the Sport Registry): a tenant picks which battery to run
 * and records results; it never invents a test at runtime. Read a sport's battery through
 * `sport(key).performance`, never by branching on the sport's name.
 */
import type { SportKey } from "../sports/sports";
import { formatSwimTime, parseSwimTime } from "../sports/swim";

export type TestUnit = "s" | "cm" | "m" | "km/h" | "reps";

export interface PerformanceTestDef {
  key: string;
  label: string;
  /** Column header ("20m", "5-0-5"). */
  short: string;
  unit: TestUnit;
  /** Lower is better (times). */
  lowerIsBetter: boolean;
  /** Decimals recorded (0.01 s for timing gates, whole cm for jumps). */
  decimals: number;
  /** Plausible range — anything outside is a typo, not a result. */
  min: number;
  max: number;
  /** Swim times show as m:ss.hh; everything else as a number + unit. */
  format: "number" | "swim_time";
  description: string;
  /**
   * The player-card attribute a personal best can inform, per sport. A swim PB maps to the
   * lane card's time directly; a sprint informs a rating (pace) through its percentile.
   */
  cardAttribute?: Partial<Record<SportKey, string>>;
}

const t = (d: PerformanceTestDef) => d;

export const PERFORMANCE_TESTS = {
  sprint_20m: t({
    key: "sprint_20m",
    label: "20m sprint",
    short: "20m",
    unit: "s",
    lowerIsBetter: true,
    decimals: 2,
    min: 2.6,
    max: 7,
    format: "number",
    description: "Standing start, timing gates at 0 and 20 m. Best of two.",
    cardAttribute: { football: "pac" },
  }),
  agility_505: t({
    key: "agility_505",
    label: "5-0-5 agility",
    short: "5-0-5",
    unit: "s",
    lowerIsBetter: true,
    decimals: 2,
    min: 1.8,
    max: 4.5,
    format: "number",
    description: "Sprint 15 m, turn on the line, 5 m back through the gate. Best of two per side.",
    cardAttribute: { football: "dri" },
  }),
  yoyo_ir1: t({
    key: "yoyo_ir1",
    label: "Yo-Yo IR1",
    short: "Yo-Yo",
    unit: "m",
    lowerIsBetter: false,
    decimals: 0,
    min: 40,
    max: 3200,
    format: "number",
    description: "Yo-Yo intermittent recovery level 1 — total distance covered.",
    cardAttribute: { football: "phy" },
  }),
  vertical_jump: t({
    key: "vertical_jump",
    label: "Vertical jump",
    short: "Jump",
    unit: "cm",
    lowerIsBetter: false,
    decimals: 0,
    min: 5,
    max: 100,
    format: "number",
    description: "Countermovement jump, hands on hips. Best of three.",
  }),
  lane_agility: t({
    key: "lane_agility",
    label: "Lane agility",
    short: "Lane",
    unit: "s",
    lowerIsBetter: true,
    decimals: 2,
    min: 9,
    max: 25,
    format: "number",
    description: "Around the key: sprint, shuffle, back-pedal, shuffle.",
  }),
  spider_drill: t({
    key: "spider_drill",
    label: "Spider drill",
    short: "Spider",
    unit: "s",
    lowerIsBetter: true,
    decimals: 2,
    min: 12,
    max: 40,
    format: "number",
    description: "Five balls from the centre mark to the court corners and back.",
    cardAttribute: { tennis: "movement" },
  }),
  serve_speed: t({
    key: "serve_speed",
    label: "Serve speed",
    short: "Serve",
    unit: "km/h",
    lowerIsBetter: false,
    decimals: 0,
    min: 40,
    max: 230,
    format: "number",
    description: "Fastest first serve in, radar gun, best of five.",
  }),
  sit_and_reach: t({
    key: "sit_and_reach",
    label: "Sit and reach",
    short: "Reach",
    unit: "cm",
    lowerIsBetter: false,
    decimals: 0,
    min: -20,
    max: 50,
    format: "number",
    description: "Flexibility: reach past the toes (negative = short of them).",
  }),
  swim_50_free: t({
    key: "swim_50_free",
    label: "50m freestyle time trial",
    short: "50 free",
    unit: "s",
    lowerIsBetter: true,
    decimals: 2,
    min: 20,
    max: 180,
    format: "swim_time",
    description: "Dive start, electronic or hand timing.",
    cardAttribute: { swimming: "free50" },
  }),
  swim_50_back: t({
    key: "swim_50_back",
    label: "50m backstroke time trial",
    short: "50 back",
    unit: "s",
    lowerIsBetter: true,
    decimals: 2,
    min: 22,
    max: 180,
    format: "swim_time",
    description: "In-water start.",
    cardAttribute: { swimming: "back50" },
  }),
  swim_50_breast: t({
    key: "swim_50_breast",
    label: "50m breaststroke time trial",
    short: "50 breast",
    unit: "s",
    lowerIsBetter: true,
    decimals: 2,
    min: 24,
    max: 200,
    format: "swim_time",
    description: "Dive start.",
    cardAttribute: { swimming: "breast50" },
  }),
  swim_50_fly: t({
    key: "swim_50_fly",
    label: "50m butterfly time trial",
    short: "50 fly",
    unit: "s",
    lowerIsBetter: true,
    decimals: 2,
    min: 21,
    max: 200,
    format: "swim_time",
    description: "Dive start.",
    cardAttribute: { swimming: "fly50" },
  }),
  swim_100_free: t({
    key: "swim_100_free",
    label: "100m freestyle time trial",
    short: "100 free",
    unit: "s",
    lowerIsBetter: true,
    decimals: 2,
    min: 45,
    max: 360,
    format: "swim_time",
    description: "Dive start; 50 m split optional.",
  }),
} as const satisfies Record<string, PerformanceTestDef>;

export type PerformanceTestKey = keyof typeof PERFORMANCE_TESTS;

export const PERFORMANCE_TEST_KEYS = Object.keys(PERFORMANCE_TESTS) as PerformanceTestKey[];

export function isPerformanceTestKey(key: string): key is PerformanceTestKey {
  return Object.prototype.hasOwnProperty.call(PERFORMANCE_TESTS, key);
}

export function performanceTest(key: string): PerformanceTestDef {
  if (!isPerformanceTestKey(key)) throw new Error(`Unknown performance test "${key}"`);
  return PERFORMANCE_TESTS[key];
}

// --- batteries per sport × age -------------------------------------------------------------

export interface BatteryBand {
  /** Inclusive age range (years on the test day). */
  minAge: number;
  maxAge: number;
  tests: readonly PerformanceTestKey[];
}

export interface PerformanceConfig {
  /** Age bands in ascending order; the first band that contains the age wins. */
  battery: readonly BatteryBand[];
}

export const PERFORMANCE_CONFIG = {
  football: {
    battery: [
      { minAge: 5, maxAge: 11, tests: ["sprint_20m", "agility_505", "vertical_jump"] },
      { minAge: 12, maxAge: 99, tests: ["sprint_20m", "agility_505", "vertical_jump", "yoyo_ir1"] },
    ],
  },
  swimming: {
    battery: [
      {
        minAge: 5,
        maxAge: 11,
        tests: ["swim_50_free", "swim_50_back", "swim_50_breast", "swim_50_fly"],
      },
      {
        minAge: 12,
        maxAge: 99,
        tests: ["swim_50_free", "swim_50_back", "swim_50_breast", "swim_50_fly", "swim_100_free"],
      },
    ],
  },
  tennis: {
    battery: [
      { minAge: 5, maxAge: 11, tests: ["sprint_20m", "spider_drill"] },
      { minAge: 12, maxAge: 99, tests: ["sprint_20m", "spider_drill", "serve_speed"] },
    ],
  },
  basketball: {
    battery: [{ minAge: 5, maxAge: 99, tests: ["sprint_20m", "lane_agility", "vertical_jump"] }],
  },
  karate: {
    battery: [{ minAge: 5, maxAge: 99, tests: ["sit_and_reach", "vertical_jump", "sprint_20m"] }],
  },
  volleyball: {
    battery: [{ minAge: 5, maxAge: 99, tests: ["sprint_20m", "agility_505", "vertical_jump"] }],
  },
  handball: {
    battery: [
      { minAge: 5, maxAge: 11, tests: ["sprint_20m", "agility_505", "vertical_jump"] },
      { minAge: 12, maxAge: 99, tests: ["sprint_20m", "agility_505", "vertical_jump", "yoyo_ir1"] },
    ],
  },
  padel: {
    battery: [{ minAge: 5, maxAge: 99, tests: ["sprint_20m", "spider_drill"] }],
  },
  athletics: {
    battery: [{ minAge: 5, maxAge: 99, tests: ["sprint_20m", "vertical_jump", "agility_505"] }],
  },
  gymnastics: {
    battery: [{ minAge: 5, maxAge: 99, tests: ["sit_and_reach", "vertical_jump"] }],
  },
  generic: {
    battery: [{ minAge: 5, maxAge: 99, tests: ["sprint_20m", "vertical_jump"] }],
  },
} as const satisfies Record<SportKey, PerformanceConfig>;

/** "U10" → 10, "U12 Girls" → 12, "Senior" → null. */
export function ageFromAgeGroup(ageGroup: string): number | null {
  const m = /U\s?(\d{1,2})/i.exec(ageGroup);
  return m ? Number(m[1]) : null;
}

/**
 * The tests a sport runs at an age. Accepts a number (years) or an age group ("U10" —
 * the band is chosen by the group's upper age). Unknown ages get the oldest band.
 */
export function batteryFor(
  config: PerformanceConfig,
  age: number | string,
): readonly PerformanceTestKey[] {
  const years = typeof age === "number" ? age : ageFromAgeGroup(age);
  const bands = config.battery;
  if (years === null) return bands[bands.length - 1]?.tests ?? [];
  // An "U10" group is 9-year-olds; use the upper age minus one so U12 still runs the U12 battery.
  const a = typeof age === "number" ? years : years - 1;
  const band = bands.find((b) => a >= b.minAge && a <= b.maxAge) ?? bands[bands.length - 1];
  return band?.tests ?? [];
}

// --- values ---------------------------------------------------------------------------------

/** Rounds to the test's recorded precision. */
export function roundTestValue(test: PerformanceTestDef, value: number): number {
  const f = 10 ** test.decimals;
  return Math.round(value * f + Number.EPSILON * Math.sign(value)) / f;
}

/** Why a value can't be recorded for this test, or null. */
export function validateTestValue(test: PerformanceTestDef, value: number): string | null {
  if (!Number.isFinite(value)) return `Enter a number for ${test.label}`;
  if (value < test.min || value > test.max)
    return `${test.label} must be between ${formatTestValue(test, test.min)} and ${formatTestValue(test, test.max)}`;
  return null;
}

/** "3.42 s", "38 cm", "1:04.10". */
export function formatTestValue(
  test: PerformanceTestDef,
  value: number | null | undefined,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (test.format === "swim_time") return formatSwimTime(value);
  return `${value.toFixed(test.decimals)} ${test.unit}`;
}

/** Parses what a coach typed: swim times accept "1:04.10"; others a plain number. */
export function parseTestValue(test: PerformanceTestDef, input: string): number | null {
  const s = input.trim().replace(",", ".");
  if (s === "") return null;
  if (test.format === "swim_time") return parseSwimTime(s);
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return roundTestValue(test, Number(s));
}

/** True when `a` is a better result than `b` for this test. */
export function isBetter(
  test: Pick<PerformanceTestDef, "lowerIsBetter">,
  a: number,
  b: number,
): boolean {
  return test.lowerIsBetter ? a < b : a > b;
}
