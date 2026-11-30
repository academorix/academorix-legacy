import type { AgeBand, ReportsThrough, SportKey } from "../../contracts/common";
import type { LeafSlot } from "./base";
import { figureParts } from "./figures";

/*
 * The participation model of the sample world (boards CcParticipation, CcWorld): athletes by
 * sport and age band for any set of areas, and the girls among them. The board's national totals
 * are the margins: 18,460 athletes, 7,199 girls, ages 4,120 / 6,980 / 5,410 / 1,950, sports 7,240
 * football, 3,150 swimming and so on. A sport's split by age is the fixture's own (fitted to the
 * margins of each office or area, rounded so every row and column adds up exactly), except
 * the board's small place (leaf c3), whose table is the board's own. Nothing here is a person.
 */

export const AGE_BANDS: readonly AgeBand[] = ["u8", "8_11", "12_15", "16_17"];

/** The sports of the table, in the board's order; `generic` is "other sports". */
export const PARTICIPATION_SPORTS = [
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
  "generic",
] as const satisfies readonly SportKey[];
export type ParticipationSport = (typeof PARTICIPATION_SPORTS)[number];

/** How the "every other sport" total of an office splits (the board's national numbers). */
const REST_SPLIT: Record<"athletics" | "volleyball" | "padel" | "handball" | "generic", number> = {
  athletics: 640,
  volleyball: 611,
  padel: 421,
  handball: 378,
  generic: 770,
};

/** Girls' share of each sport nationally (board CcParticipation); they add up to 7,199 girls. */
export const GIRLS_SHARE: Record<ParticipationSport, number> = {
  football: 0.26,
  swimming: 0.55,
  karate: 0.34,
  tennis: 0.41,
  gymnastics: 0.8,
  basketball: 0.31,
  athletics: 0.47,
  volleyball: 0.45,
  padel: 0.38,
  handball: 0.18,
  generic: 0.44,
};

/** How each sport spreads over the four age bands before it is fitted to an area's margins. */
const AGE_PROFILE: Record<ParticipationSport, readonly number[]> = {
  football: [0.2, 0.38, 0.31, 0.11],
  swimming: [0.28, 0.4, 0.24, 0.08],
  karate: [0.25, 0.35, 0.28, 0.12],
  tennis: [0.15, 0.35, 0.35, 0.15],
  gymnastics: [0.3, 0.4, 0.24, 0.06],
  basketball: [0.1, 0.3, 0.42, 0.18],
  athletics: [0.08, 0.3, 0.4, 0.22],
  volleyball: [0.1, 0.36, 0.42, 0.12],
  padel: [0.05, 0.3, 0.45, 0.2],
  handball: [0.06, 0.3, 0.44, 0.2],
  generic: [0.2, 0.36, 0.32, 0.12],
};

/**
 * How many athletes report through each channel (the fixture's own split, applied to every
 * cell): the board gives academies per channel, not athletes.
 */
export const CHANNEL_SHARE: Record<ReportsThrough, number> = {
  academorix: 0.35,
  portal: 0.5,
  import: 0.15,
};

/** Active athletes by month, December 2024 to November 2026 (the last is the board's 18,460). */
export const ACTIVE_BY_MONTH: readonly { month: string; n: number }[] = [
  { month: "2024-12-01", n: 15120 },
  { month: "2025-01-01", n: 15260 },
  { month: "2025-02-01", n: 15410 },
  { month: "2025-03-01", n: 15590 },
  { month: "2025-04-01", n: 15720 },
  { month: "2025-05-01", n: 15800 },
  { month: "2025-06-01", n: 15640 },
  { month: "2025-07-01", n: 15350 },
  { month: "2025-08-01", n: 15900 },
  { month: "2025-09-01", n: 16880 },
  { month: "2025-10-01", n: 17240 },
  { month: "2025-11-01", n: 17597 },
  { month: "2025-12-01", n: 17690 },
  { month: "2026-01-01", n: 17810 },
  { month: "2026-02-01", n: 17940 },
  { month: "2026-03-01", n: 18080 },
  { month: "2026-04-01", n: 18190 },
  { month: "2026-05-01", n: 18260 },
  { month: "2026-06-01", n: 18090 },
  { month: "2026-07-01", n: 17780 },
  { month: "2026-08-01", n: 18120 },
  { month: "2026-09-01", n: 18340 },
  { month: "2026-10-01", n: 18420 },
  { month: "2026-11-01", n: 18460 },
];
/** Girls' share nationally in the first month; it rises to the board's 39% by the last. */
export const GIRLS_SHARE_START = 0.368;

/** New registrations in the 30 days, and for a longer period. */
export const NEW_REGISTRATIONS_30D = 1240;
export const PERIOD_FACTOR = { "30d": 1, term: 2.4, year: 8 } as const;
/** Attendance, as a share of the sessions booked. */
export const ATTENDANCE_PCT = 84;

/** Athletes who joined in November 2025, by smallest area, and how many still train. */
export const RETENTION: Record<LeafSlot, { joined: number; after6: number; after12: number }> = {
  b1: { joined: 482, after6: 83, after12: 71 },
  a1: { joined: 341, after6: 82, after12: 70 },
  c1: { joined: 168, after6: 80, after12: 66 },
  c4: { joined: 57, after6: 81, after12: 68 },
  c2: { joined: 44, after6: 77, after12: 64 },
  c5: { joined: 33, after6: 79, after12: 61 },
  c3: { joined: 14, after6: 80, after12: 68 },
};

/**
 * The small place's table is the board's own: football, swimming, karate, handball and the rest
 * sports by age band. The two cells that cannot be shown beside the handball cell under the
 * floor are marked as the board marks them (raw values are the fixture's; they add up to the
 * board's totals).
 */
export const UAQ_TABLE: readonly {
  sport: ParticipationSport;
  cells: readonly [number, number, number, number];
}[] = [
  { sport: "football", cells: [48, 82, 61, 19] },
  { sport: "swimming", cells: [31, 46, 33, 10] },
  { sport: "karate", cells: [13, 27, 21, 9] },
  { sport: "handball", cells: [3, 14, 15, 6] },
  { sport: "generic", cells: [12, 22, 20, 8] },
];
/** The cells the board hides with the handball cell (row, column): all four are marked hidden. */
export const UAQ_HIDDEN: readonly (readonly [number, number])[] = [
  [2, 0],
  [2, 3],
  [3, 3],
];

type Matrix = number[][];

const sumOf = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** Splits `total` over `weights` so the parts are whole numbers that add up to `total`. */
export function shareOutInts(total: number, weights: readonly number[]): number[] {
  const w = sumOf(weights) || 1;
  const exact = weights.map((x) => (total * x) / w);
  const out = exact.map(Math.floor);
  let left = total - sumOf(out);
  const order = exact.map((e, i) => [e - out[i]!, i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i]! += 1;
    left -= 1;
  }
  return out;
}

/**
 * A table of whole numbers whose rows add up to `rows` and columns to `cols` (their sums being
 * equal), shaped like `seed`: proportional fitting, then rounding that keeps both margins.
 */
export function fitTable(
  seed: readonly (readonly number[])[],
  rows: readonly number[],
  cols: readonly number[],
): Matrix {
  let m = seed.map((r, i) => r.map((v) => v * rows[i]!));
  for (let k = 0; k < 60; k += 1) {
    m = m.map((r, i) => {
      const s = sumOf(r) || 1;
      return r.map((v) => (v * rows[i]!) / s);
    });
    const colSum = cols.map((_, j) => sumOf(m.map((r) => r[j]!)) || 1);
    m = m.map((r) => r.map((v, j) => (v * cols[j]!) / colSum[j]!));
  }
  const out = m.map((r) => r.map(Math.floor));
  const frac = m.map((r, i) => r.map((v, j) => v - out[i]![j]!));
  const rowLeft = rows.map((t, i) => t - sumOf(out[i]!));
  const colLeft = cols.map((t, j) => t - sumOf(out.map((r) => r[j]!)));
  for (;;) {
    let best: readonly [number, number] | null = null;
    for (let i = 0; i < rows.length; i += 1) {
      if (rowLeft[i]! <= 0) continue;
      for (let j = 0; j < cols.length; j += 1) {
        if (colLeft[j]! <= 0) continue;
        if (!best || frac[i]![j]! > frac[best[0]]![best[1]]!) best = [i, j];
      }
    }
    if (!best) break;
    out[best[0]]![best[1]]! += 1;
    rowLeft[best[0]]! -= 1;
    colLeft[best[1]]! -= 1;
  }
  return out;
}

/** The athletes of each sport in one piece of the sample world (an office, or one area). */
function sportCounts(f: ReturnType<typeof figureParts>[number]["figures"]): number[] {
  const rest = shareOutInts(f.sports.rest, [
    REST_SPLIT.athletics,
    REST_SPLIT.volleyball,
    REST_SPLIT.padel,
    REST_SPLIT.handball,
    REST_SPLIT.generic,
  ]);
  return [
    f.sports.football,
    f.sports.swimming,
    f.sports.karate,
    f.sports.tennis,
    f.sports.gymnastics,
    f.sports.basketball,
    ...rest,
  ];
}

export interface SportAgeCells {
  /** Every athlete: `[sport][band]`, sports in `PARTICIPATION_SPORTS` order. */
  all: Matrix;
  /** The girls among them, the same shape. */
  girls: Matrix;
}

const zeros = (): Matrix => PARTICIPATION_SPORTS.map(() => AGE_BANDS.map(() => 0));

/** The sport-by-age cells for a set of smallest areas, the board's margins kept exactly. */
export function cellsFor(leaves: readonly LeafSlot[]): SportAgeCells {
  const all = zeros();
  const girls = zeros();
  for (const { figures: f, leaf } of figureParts(leaves)) {
    const rows = sportCounts(f);
    const cols = AGE_BANDS.map((b) => f.ages[b]);
    const piece: Matrix =
      leaf === "c3"
        ? PARTICIPATION_SPORTS.map((s) => [
            ...(UAQ_TABLE.find((r) => r.sport === s)?.cells ?? [0, 0, 0, 0]),
          ])
        : fitTable(
            PARTICIPATION_SPORTS.map((s) => AGE_PROFILE[s]),
            rows,
            cols,
          );
    // The girls of each sport, fitted to the piece's own girls, then spread over the bands.
    const rowTotals = piece.map(sumOf);
    const girlsBySport = shareOutInts(
      f.girls,
      PARTICIPATION_SPORTS.map((s, i) => rowTotals[i]! * GIRLS_SHARE[s]),
    ).map((g, i) => Math.min(g, rowTotals[i]!));
    piece.forEach((row, i) => {
      const g = shareOutInts(girlsBySport[i]!, row);
      row.forEach((v, j) => {
        all[i]![j]! += v;
        girls[i]![j]! += Math.min(g[j]!, v);
      });
    });
  }
  return { all, girls };
}
