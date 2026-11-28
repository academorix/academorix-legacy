import { videoMetricDisplay, type VideoMetricUnit } from "@academorix/domain";

/*
 * Pure rules for the phone's match video screens (pilot scope: upload, who is who, player
 * statistics, coach-only review). No React and no native import, so `video-review.test.ts` runs
 * under plain vitest. The server decides who may read or change anything; this file only orders,
 * words and groups what the server answered.
 *
 * Nothing here recognises a face: a track is a shirt number the analysis read, with a confidence.
 */

/** At or above this share a number counts as read clearly (the "High confidence" pill's line). */
export const CLEAR_READING = 0.85;

/** The default of the server's `confidenceThreshold`, used when a caller has none. */
export const DEFAULT_CONFIDENCE_THRESHOLD = 0.7;

/** A confidence as "62 in 100" (whole numbers, clamped), never a bare decimal. */
export function inHundred(confidence: number): number {
  if (!Number.isFinite(confidence)) return 0;
  return Math.min(100, Math.max(0, Math.round(confidence * 100)));
}

export type NumberReading = "none" | "clear" | "fair" | "unclear";

/**
 * How well the shirt number was read, in words: `none` (no number), `clear` (at or above 85 in
 * 100), `fair` (at or above the server's threshold) and `unclear` (below it, "but not clearly").
 */
export function numberReading(
  track: { shirtNumber: number | null; numberConfidence: number },
  threshold: number = DEFAULT_CONFIDENCE_THRESHOLD,
): NumberReading {
  if (track.shirtNumber === null) return "none";
  if (track.numberConfidence >= Math.max(CLEAR_READING, threshold)) return "clear";
  if (track.numberConfidence >= threshold) return "fair";
  return "unclear";
}

// --- who is who ----------------------------------------------------------------------------------

/** The slice of the server's identity row the review rules read. */
export interface ReviewTrack {
  trackId: string;
  role: "player" | "goalkeeper" | "referee";
  ours: boolean;
  shirtNumber: number | null;
  numberConfidence: number;
  athleteId: string | null;
  suggestedAthleteId: string | null;
  confirmed: boolean;
}

export interface ReviewRosterEntry {
  athleteId: string;
  name: string;
  shirtNumber: number | null;
  consented: boolean;
}

const byNumberThenId = (a: ReviewTrack, b: ReviewTrack) => {
  if (a.shirtNumber === null && b.shirtNumber !== null) return 1;
  if (a.shirtNumber !== null && b.shirtNumber === null) return -1;
  if (a.shirtNumber !== null && b.shirtNumber !== null && a.shirtNumber !== b.shirtNumber)
    return a.shirtNumber - b.shirtNumber;
  return a.trackId.localeCompare(b.trackId);
};

/** Our tracks (never the referee) a coach has not confirmed yet, by shirt number. */
export function tracksToConfirm<T extends ReviewTrack>(tracks: readonly T[]): T[] {
  return tracks.filter((x) => x.ours && x.role !== "referee" && !x.confirmed).sort(byNumberThenId);
}

/**
 * Why a row is on the "to confirm" list: `number` when the shirt number was read well enough to
 * suggest someone ("by shirt number"), `check` when the number is doubtful or missing ("check
 * this number").
 */
export function confirmReason(
  track: ReviewTrack,
  threshold: number = DEFAULT_CONFIDENCE_THRESHOLD,
): "number" | "check" {
  const reading = numberReading(track, threshold);
  return reading === "clear" || reading === "fair" ? "number" : "check";
}

export interface SheetOption {
  athleteId: string;
  name: string;
  shirtNumber: number | null;
  /** The shirt number this player wears is the one the analysis read. */
  numberMatch: boolean;
  /** The server suggested this player for the track. */
  suggested: boolean;
  /** A player without a video analysis consent can never be picked. */
  pickable: boolean;
}

/**
 * The "Who wears #N?" list, in the order the sheet shows it: the server's suggestion first, then
 * players wearing the number that was read, then the rest by shirt number (no number last), then
 * by name. Players without a video analysis consent keep their place in that order but come
 * after every pickable player, and are never `pickable`.
 */
export function sheetOptions(
  track: Pick<ReviewTrack, "shirtNumber" | "suggestedAthleteId">,
  roster: readonly ReviewRosterEntry[],
): SheetOption[] {
  const rank = (o: SheetOption) => (o.suggested ? 0 : o.numberMatch ? 1 : 2);
  return roster
    .map<SheetOption>((r) => ({
      athleteId: r.athleteId,
      name: r.name,
      shirtNumber: r.shirtNumber,
      numberMatch: track.shirtNumber !== null && r.shirtNumber === track.shirtNumber,
      suggested: r.athleteId === track.suggestedAthleteId,
      pickable: r.consented,
    }))
    .sort((a, b) => {
      if (a.pickable !== b.pickable) return a.pickable ? -1 : 1;
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      if (a.shirtNumber === null && b.shirtNumber !== null) return 1;
      if (a.shirtNumber !== null && b.shirtNumber === null) return -1;
      if (a.shirtNumber !== null && b.shirtNumber !== null && a.shirtNumber !== b.shirtNumber)
        return a.shirtNumber - b.shirtNumber;
      return a.name.localeCompare(b.name);
    });
}

/**
 * The player the sheet starts on: the track's confirmed player, else the suggestion, and only
 * while that player can be picked. Null means nothing is chosen yet.
 */
export function initialPick(
  track: Pick<ReviewTrack, "athleteId" | "suggestedAthleteId">,
  options: readonly SheetOption[],
): string | null {
  for (const id of [track.athleteId, track.suggestedAthleteId]) {
    if (id && options.some((o) => o.athleteId === id && o.pickable)) return id;
  }
  return null;
}

/** A pick can be confirmed only when it is a pickable player of the list. */
export function canConfirmPick(pick: string | null, options: readonly SheetOption[]): boolean {
  return pick !== null && options.some((o) => o.athleteId === pick && o.pickable);
}

// --- numbers -------------------------------------------------------------------------------------

/** The order the board shows a player's numbers in; any other metric follows, in server order. */
export const METRIC_ORDER: readonly string[] = [
  "minutes_on_pitch",
  "distance_m",
  "sprints",
  "high_speed_distance_m",
  "top_speed_mps",
  "passes",
  "shots",
  "goals",
  "saves",
  "involvements",
];

/** Metrics in the board's order; unknown metrics keep their relative order at the end. */
export function orderMetrics<T extends { metric: string }>(metrics: readonly T[]): T[] {
  const rank = (m: string) => {
    const i = METRIC_ORDER.indexOf(m);
    return i === -1 ? METRIC_ORDER.length : i;
  };
  return metrics
    .map((m, i) => ({ m, i }))
    .sort((a, b) => rank(a.m.metric) - rank(b.m.metric) || a.i - b.i)
    .map((x) => x.m);
}

export type ShownUnit = VideoMetricUnit | "km";

/**
 * A metric as a person reads it: distance from 1,000 m is shown in km with one decimal ("3.1 km"),
 * everything else as `videoMetricDisplay` says.
 */
export function shownMetric(
  metric: string,
  value: number,
): { value: number; unit: ShownUnit; decimals: number } {
  const d = videoMetricDisplay(metric, value);
  if (d.unit === "m" && Math.abs(d.value) >= 1000) {
    return { value: Math.round(d.value / 100) / 10, unit: "km", decimals: 1 };
  }
  return d;
}

/** A metric's confidence in words: `high` (85 in 100 and up) or `good`. */
export function metricConfidenceWord(confidence: number): "high" | "good" {
  return confidence >= CLEAR_READING ? "high" : "good";
}

// --- the family's matches ------------------------------------------------------------------------

/** Approved matches, newest approval first (a stable order for the list). */
export function newestMatchesFirst<T extends { approvedAt: string; matchId: string }>(
  matches: readonly T[],
): T[] {
  return [...matches].sort(
    (a, b) => b.approvedAt.localeCompare(a.approvedAt) || a.matchId.localeCompare(b.matchId),
  );
}

/**
 * The family's cards: one per child per approved match, newest match first, children by name.
 * A child with no number to show is left out (nothing is shown for them, not an empty card).
 */
export function summaryCards<
  M extends {
    matchId: string;
    approvedAt: string;
    athletes: readonly { athleteId: string; firstName: string; metrics: readonly unknown[] }[];
  },
>(matches: readonly M[]): { match: M; athlete: M["athletes"][number] }[] {
  const out: { match: M; athlete: M["athletes"][number] }[] = [];
  for (const match of newestMatchesFirst(matches)) {
    const athletes = [...match.athletes]
      .filter((a) => a.metrics.length > 0)
      .sort(
        (a, b) => a.firstName.localeCompare(b.firstName) || a.athleteId.localeCompare(b.athleteId),
      );
    for (const athlete of athletes) out.push({ match, athlete });
  }
  return out;
}
