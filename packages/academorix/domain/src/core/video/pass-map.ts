/**
 * The pass map, pass patterns and the player quadrant chart (ACA-1430, flag `video.passMap`), made
 * from the pass events a match already holds (`kind: "pass"` in the result contract). Pure: the
 * service hands in the events and the players it may list; nothing here reads a person, a consent
 * or a clock.
 *
 * What the data can and cannot say. A pass event is one spot on the pitch at one time, for the
 * player who played it. It carries no receiver and no end spot. A pass is therefore LINKED to the
 * next pass event of a different player of our side that follows within `PASS_LINK_MAX_GAP_MS`:
 * the receiver is the next player to play the ball, and the end spot is where that player was when
 * they played it. A pass with no such follower (the next pass is an opponent's, the same player's,
 * or too late) is shown as a start spot only. No direction of play is assumed (sides change ends),
 * so every measure here is direction-free: lengths, across or along the pitch, zones.
 *
 * Who is named. Only the players the caller lists carry a number and a label, and the caller lists
 * a number and a label only for a track a coach confirmed, whose athlete still has a video
 * consent. Every other pass of ours is listed under its track id with no number and no label. A
 * pass event with no track (an opponent's, or one of a child whose track was unlinked) is only
 * counted in `totals.unattributed`: no map point, no pair, no player.
 *
 * No words here: bands, lanes and quadrants are tokens the apps say in their own terms.
 */

/** A pass is linked to the next pass of another of our players only inside this gap (ms). */
export const PASS_LINK_MAX_GAP_MS = 8_000;

/** Passes below this confidence stay out of the map, the patterns and the chart (counted apart). */
export const PASS_MIN_CONFIDENCE = 0.5;

/** A linked pass is short below this share of the pitch length, long from `PASS_BAND_LONG_MIN`. */
export const PASS_BAND_SHORT_MAX = 0.12;
export const PASS_BAND_LONG_MIN = 0.27;

/** Pass origins are counted on a grid of this many columns (along the pitch) and rows (across). */
export const PASS_GRID_COLS = 3;
export const PASS_GRID_ROWS = 3;

/** A pair (passer to receiver) is a pattern from this many linked passes; at most this many pairs. */
export const PASS_PATTERN_PAIR_MIN = 2;
export const PASS_PATTERN_PAIRS_MAX = 10;

/** A player is plotted on the quadrant chart from this many linked passes, and it reads from this many players. */
export const PASS_QUADRANT_MIN_LINKED = 5;
export const PASS_QUADRANT_MIN_PLOTTED = 4;

/*
 * Written out as unions, not `(typeof LIST)[number]`: these types sit in the service's API shapes and
 * Encore's parser does not read an indexed access type there.
 */
export type VideoPassBand = "short" | "medium" | "long";
export const VIDEO_PASS_BANDS: readonly VideoPassBand[] = ["short", "medium", "long"];

/** Busy / quiet: passes played against the team's middle player; long / short: how far they travel. */
export type VideoPassQuadrant = "busy_long" | "busy_short" | "quiet_long" | "quiet_short";
export const VIDEO_PASS_QUADRANTS: readonly VideoPassQuadrant[] = [
  "busy_long",
  "busy_short",
  "quiet_long",
  "quiet_short",
];

export interface PassEventInput {
  tMs: number;
  /** One of our tracks, or null (an opponent's pass, a team-level event, an unlinked child's). */
  trackId: string | null;
  xM: number | null;
  yM: number | null;
  confidence: number;
}

/** A player of our side the caller may list. Number and label only when confirmed and consented. */
export interface PassPlayerInput {
  trackId: string;
  number: number | null;
  label: string;
}

export interface PassMapInput {
  pitch: { lengthM: number; widthM: number };
  /** Every pass event of the match that is not removed, in any order. */
  events: readonly PassEventInput[];
  /** Our side's tracks; a pass of any other track counts as unattributed. */
  players: readonly PassPlayerInput[];
  /** Only passes from this time (ms), when set. */
  fromMs?: number | null;
  /** Only passes up to this time (ms), when set. */
  toMs?: number | null;
}

export interface PassPoint {
  tMs: number;
  trackId: string;
  from: { xM: number; yM: number };
  /** Where the next player of ours played the ball: null when the pass is not linked. */
  to: { xM: number; yM: number } | null;
  toTrackId: string | null;
  /** Metres from start to end, one decimal; null when not linked. */
  lengthM: number | null;
  confidence: number;
}

export interface PassPlayerStat {
  trackId: string;
  number: number | null;
  label: string;
  /** Passes counted (confident ones, with or without a spot). */
  passes: number;
  /** Of them, the ones with a spot (the map points). */
  placed: number;
  /** Linked passes this player played, and the ones this player received. */
  linked: number;
  received: number;
  /** Mean length of the linked passes (one decimal); null with none. */
  avgLengthM: number | null;
}

export interface PassPair {
  fromTrackId: string;
  toTrackId: string;
  count: number;
}

export interface PassQuadrantPoint {
  trackId: string;
  number: number | null;
  label: string;
  passes: number;
  avgLengthM: number;
  /** Null until the chart reads (`PassQuadrantChart.ready`). */
  quadrant: VideoPassQuadrant | null;
}

export interface PassQuadrantChart {
  xAxis: "passes";
  yAxis: "avg_length_m";
  minLinked: number;
  /** True from `PASS_QUADRANT_MIN_PLOTTED` plotted players: only then are the splits and quadrants set. */
  ready: boolean;
  /** The middle player's passes and mean length (the lines the quadrants meet at); null until ready. */
  splitX: number | null;
  splitY: number | null;
  points: PassQuadrantPoint[];
  /** Players with passes but too few linked ones to plot. */
  notPlotted: number;
}

export interface VideoPassMapResult {
  pitch: { lengthM: number; widthM: number };
  range: { fromMs: number | null; toMs: number | null };
  totals: {
    /** Pass events in the range. */
    events: number;
    /** Confident passes of our listed players (the ones every number below is made of). */
    counted: number;
    /** No track, or a track the caller did not list (an opponent's pass, an unlinked child's). */
    unattributed: number;
    /** Ours, but under `PASS_MIN_CONFIDENCE`. */
    lowConfidence: number;
    /** Counted, but with no spot: in a player's count, not on the map. */
    unplaced: number;
    linked: number;
  };
  /** The map points, in time order. */
  passes: PassPoint[];
  players: PassPlayerStat[];
  patterns: {
    pairs: PassPair[];
    /** Linked passes by length, as a share of the pitch length. */
    bands: { short: number; medium: number; long: number };
    /** Linked passes that travel more along the pitch than across it, and the others. */
    lanes: { lengthwise: number; across: number };
    /** Pass origins in `cols` x `rows` cells, row-major from the pitch origin (x along the length). */
    grid: { cols: number; rows: number; cells: number[] };
    /** Pass origins by half of the pitch: `xHalf` 0 is the low-x half, `yHalf` 0 the low-y half. */
    halves: { xHalf: 0 | 1; yHalf: 0 | 1; passes: number }[];
  };
  quadrant: PassQuadrantChart;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** `t12` before `t3`'s later siblings: the worker's numeric order, text last. */
const trackOrder = (a: string, b: string): number => {
  const na = Number(a.slice(1));
  const nb = Number(b.slice(1));
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return a < b ? -1 : a > b ? 1 : 0;
};

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const hi = s[mid] ?? 0;
  const lo = s[mid - 1] ?? hi;
  return s.length % 2 ? hi : (lo + hi) / 2;
}

interface Counted {
  tMs: number;
  trackId: string;
  xM: number | null;
  yM: number | null;
  confidence: number;
}

interface PlayerAcc {
  passes: number;
  placed: number;
  linked: number;
  received: number;
  lengthSum: number;
}

/** The pass map, patterns and quadrant chart of one match. */
export function buildPassMap(input: PassMapInput): VideoPassMapResult {
  const { pitch } = input;
  const fromMs = input.fromMs ?? null;
  const toMs = input.toMs ?? null;
  const listed = new Map(input.players.map((p) => [p.trackId, p] as const));

  const inRange = input.events
    .filter((e) => (fromMs === null || e.tMs >= fromMs) && (toMs === null || e.tMs <= toMs))
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.tMs - b.e.tMs || a.i - b.i)
    .map((x) => x.e);

  let unattributed = 0;
  let lowConfidence = 0;
  let unplaced = 0;
  // The ball's sequence: every confident pass of either side, so an opponent's pass between two of
  // ours breaks the link. An entry is null for a pass that is not one of our listed players'.
  const sequence: (Counted | null)[] = [];
  for (const e of inRange) {
    const trackId = e.trackId;
    if (trackId === null || !listed.has(trackId)) {
      unattributed += 1;
      if (e.confidence >= PASS_MIN_CONFIDENCE) sequence.push(null);
      continue;
    }
    if (e.confidence < PASS_MIN_CONFIDENCE) {
      lowConfidence += 1;
      continue;
    }
    if (e.xM === null || e.yM === null) unplaced += 1;
    sequence.push({ tMs: e.tMs, trackId, xM: e.xM, yM: e.yM, confidence: e.confidence });
  }

  const acc = new Map<string, PlayerAcc>();
  const accOf = (trackId: string): PlayerAcc => {
    const have = acc.get(trackId);
    if (have) return have;
    const made: PlayerAcc = { passes: 0, placed: 0, linked: 0, received: 0, lengthSum: 0 };
    acc.set(trackId, made);
    return made;
  };

  const passes: PassPoint[] = [];
  const pairCounts = new Map<string, PassPair>();
  const bands = { short: 0, medium: 0, long: 0 };
  const lanes = { lengthwise: 0, across: 0 };
  const grid = Array.from({ length: PASS_GRID_COLS * PASS_GRID_ROWS }, () => 0);
  const halves = [0, 0, 0, 0];
  let counted = 0;
  let linkedTotal = 0;

  const lengthM = Math.max(pitch.lengthM, 1);
  const widthM = Math.max(pitch.widthM, 1);

  for (const [i, p] of sequence.entries()) {
    if (!p) continue;
    counted += 1;
    const mine = accOf(p.trackId);
    mine.passes += 1;
    if (p.xM === null || p.yM === null) continue;
    mine.placed += 1;
    const col = Math.min(
      PASS_GRID_COLS - 1,
      Math.floor((clamp(p.xM, 0, lengthM) / lengthM) * PASS_GRID_COLS),
    );
    const row = Math.min(
      PASS_GRID_ROWS - 1,
      Math.floor((clamp(p.yM, 0, widthM) / widthM) * PASS_GRID_ROWS),
    );
    grid[row * PASS_GRID_COLS + col] = (grid[row * PASS_GRID_COLS + col] ?? 0) + 1;
    const half = (p.xM >= lengthM / 2 ? 1 : 0) + (p.yM >= widthM / 2 ? 2 : 0);
    halves[half] = (halves[half] ?? 0) + 1;

    const next = sequence[i + 1] ?? null;
    if (
      next !== null &&
      next.trackId !== p.trackId &&
      next.xM !== null &&
      next.yM !== null &&
      next.tMs - p.tMs <= PASS_LINK_MAX_GAP_MS
    ) {
      const length = Math.hypot(next.xM - p.xM, next.yM - p.yM);
      mine.linked += 1;
      mine.lengthSum += length;
      accOf(next.trackId).received += 1;
      linkedTotal += 1;
      const ratio = length / lengthM;
      bands[
        ratio < PASS_BAND_SHORT_MAX ? "short" : ratio >= PASS_BAND_LONG_MIN ? "long" : "medium"
      ] += 1;
      if (Math.abs(next.xM - p.xM) >= Math.abs(next.yM - p.yM)) lanes.lengthwise += 1;
      else lanes.across += 1;
      const key = `${p.trackId}>${next.trackId}`;
      const pair = pairCounts.get(key);
      if (pair) pair.count += 1;
      else pairCounts.set(key, { fromTrackId: p.trackId, toTrackId: next.trackId, count: 1 });
      passes.push({
        tMs: p.tMs,
        trackId: p.trackId,
        from: { xM: p.xM, yM: p.yM },
        to: { xM: next.xM, yM: next.yM },
        toTrackId: next.trackId,
        lengthM: round1(length),
        confidence: p.confidence,
      });
    } else {
      passes.push({
        tMs: p.tMs,
        trackId: p.trackId,
        from: { xM: p.xM, yM: p.yM },
        to: null,
        toTrackId: null,
        lengthM: null,
        confidence: p.confidence,
      });
    }
  }

  const players: PassPlayerStat[] = [...acc.entries()]
    .map(([trackId, a]) => {
      const who = listed.get(trackId);
      return {
        trackId,
        number: who?.number ?? null,
        label: who?.label ?? "",
        passes: a.passes,
        placed: a.placed,
        linked: a.linked,
        received: a.received,
        avgLengthM: a.linked ? round1(a.lengthSum / a.linked) : null,
      };
    })
    .sort((a, b) => b.passes - a.passes || trackOrder(a.trackId, b.trackId));

  const pairs = [...pairCounts.values()]
    .filter((p) => p.count >= PASS_PATTERN_PAIR_MIN)
    .sort(
      (a, b) =>
        b.count - a.count ||
        trackOrder(a.fromTrackId, b.fromTrackId) ||
        trackOrder(a.toTrackId, b.toTrackId),
    )
    .slice(0, PASS_PATTERN_PAIRS_MAX);

  const plottable = players.filter(
    (p): p is PassPlayerStat & { avgLengthM: number } =>
      p.linked >= PASS_QUADRANT_MIN_LINKED && p.avgLengthM !== null,
  );
  const ready = plottable.length >= PASS_QUADRANT_MIN_PLOTTED;
  const splitX = ready ? median(plottable.map((p) => p.passes)) : null;
  const splitY = ready ? median(plottable.map((p) => p.avgLengthM)) : null;
  const points: PassQuadrantPoint[] = plottable.map((p) => ({
    trackId: p.trackId,
    number: p.number,
    label: p.label,
    passes: p.passes,
    avgLengthM: p.avgLengthM,
    quadrant:
      splitX === null || splitY === null
        ? null
        : p.passes >= splitX
          ? p.avgLengthM >= splitY
            ? "busy_long"
            : "busy_short"
          : p.avgLengthM >= splitY
            ? "quiet_long"
            : "quiet_short",
  }));

  return {
    pitch: { lengthM: pitch.lengthM, widthM: pitch.widthM },
    range: { fromMs, toMs },
    totals: {
      events: inRange.length,
      counted,
      unattributed,
      lowConfidence,
      unplaced,
      linked: linkedTotal,
    },
    passes,
    players,
    patterns: {
      pairs,
      bands,
      lanes,
      grid: { cols: PASS_GRID_COLS, rows: PASS_GRID_ROWS, cells: grid },
      halves: [
        { xHalf: 0, yHalf: 0, passes: halves[0] ?? 0 },
        { xHalf: 1, yHalf: 0, passes: halves[1] ?? 0 },
        { xHalf: 0, yHalf: 1, passes: halves[2] ?? 0 },
        { xHalf: 1, yHalf: 1, passes: halves[3] ?? 0 },
      ],
    },
    quadrant: {
      xAxis: "passes",
      yAxis: "avg_length_m",
      minLinked: PASS_QUADRANT_MIN_LINKED,
      ready,
      splitX,
      splitY,
      points,
      notPlotted: players.length - plottable.length,
    },
  };
}
