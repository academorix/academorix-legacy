// Academorix file contract:
// Purpose: the pure rules of the match data (`video.analysis.matchData`, ACA-2829): what a job spec asks the worker for, what an ingested result keeps (opponents anonymous, only our side's tracks), and the checks on a coach's edit of an event's match-data fields.
// Boundary: no Encore, no database; pipeline.ts stores what these functions keep, events-api.ts turns a reason into a refusal. Positions, times, counts and confidences only: never a frame, a face or an athlete id.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import {
  sportMatchData,
  VIDEO_EVENT_OUTCOMES,
  VIDEO_PASS_OUTCOMES,
  VIDEO_SET_PIECE_TYPES,
  videoDetectedConfidence,
  videoPeriodsReason,
  videoSideOfUs,
  type VideoEventV1,
  type VideoPeriodMetricV1,
  type VideoPeriodV1,
  type VideoResultV1,
  type VideoSetPieceType,
} from "@academorix/domain";

// --- the job spec ------------------------------------------------------------------------------

/** What the worker is asked for (the `matchData` block of its job spec, `workers/vision/video-analysis`). */
export interface MatchDataJobSpec {
  /** A coach's period marks in video time, or null: the worker finds the breaks itself. */
  periods: { startMs: number; endMs: number }[] | null;
  /** The sport's usual number of periods: picks which breaks to keep, never forces a count. */
  expectedPeriods: number;
  /** The set pieces the sport looks for; empty: none are searched. */
  setPieces: VideoSetPieceType[];
  setPieceGeometry?: { penaltyMarkM: number; goalAreaDepthM: number; goalAreaHalfWidthM: number };
  /** The sport's pressing rule; absent: no press events. */
  press?: { radiusM: number; minS: number; minPressers: number };
}

/**
 * The match-data block of a job spec: the sport's rules (`sportMatchData(key)`, never a branch on a
 * sport's name) and the periods a coach marked, if any. Numbers only.
 */
export function matchDataSpecFor(
  sportKey: string | null | undefined,
  coachPeriods: readonly { startMs: number; endMs: number }[],
): MatchDataJobSpec {
  const md = sportMatchData(sportKey);
  const spec: MatchDataJobSpec = {
    periods: coachPeriods.length
      ? coachPeriods.map((p) => ({ startMs: p.startMs, endMs: p.endMs }))
      : null,
    expectedPeriods: md.periods.count,
    setPieces: [...md.setPieces],
  };
  if (md.setPieces.length && md.setPieceGeometry)
    spec.setPieceGeometry = { ...md.setPieceGeometry };
  if (md.press)
    spec.press = {
      radiusM: md.press.radiusM,
      minS: md.press.minS,
      minPressers: md.press.minPressers,
    };
  return spec;
}

// --- what an ingested result keeps -------------------------------------------------------------

/** The match-data columns of one stored event (all null when there is none). */
export interface StoredEventExtras {
  side: string | null;
  period: number | null;
  receiverTrackId: string | null;
  endXM: number | null;
  endYM: number | null;
  direction: string | null;
  outcome: string | null;
  setPiece: string | null;
  pressers: number | null;
  detailConfidence: number | null;
}

const NO_EXTRAS: StoredEventExtras = {
  side: null,
  period: null,
  receiverTrackId: null,
  endXM: null,
  endYM: null,
  direction: null,
  outcome: null,
  setPiece: null,
  pressers: null,
  detailConfidence: null,
};

/**
 * What an ingested event keeps of its match data. Off (the flag): nothing. On: the side, period,
 * end point, direction, outcome, set-piece type and pressers as the worker found them; the receiver
 * only when passer AND receiver are tracks of our side (an opponent has no track and so no receiver;
 * a receiver can't point at an opponent); the detail's confidence never above the event's stored one
 * (a press and a set piece are capped below the family floor, goals-saves.ts).
 */
export function eventExtras(
  e: VideoEventV1,
  ours: ReadonlySet<string>,
  flagOn: boolean,
): StoredEventExtras {
  if (!flagOn) return NO_EXTRAS;
  const stored = videoDetectedConfidence(e.kind, e.confidence);
  const receiverKept =
    e.receiverTrackId !== undefined &&
    e.trackId !== null &&
    ours.has(e.trackId) &&
    ours.has(e.receiverTrackId);
  return {
    side: e.side ?? null,
    period: e.period ?? null,
    receiverTrackId: receiverKept ? (e.receiverTrackId ?? null) : null,
    endXM: e.endXM ?? null,
    endYM: e.endYM ?? null,
    direction: e.direction ?? null,
    outcome: e.outcome ?? null,
    setPiece: e.setPiece ?? null,
    pressers: e.pressers ?? null,
    detailConfidence:
      e.detailConfidence === undefined ? null : Math.min(stored, e.detailConfidence),
  };
}

/** A stored period: the worker's `spec` (the coach's marks it was told) is the coach's, `detected` stays. */
export interface StoredPeriod {
  idx: number;
  startMs: number;
  endMs: number;
  source: "coach" | "detected";
  confidence: number;
}

export function storedPeriods(
  periods: readonly VideoPeriodV1[] | undefined,
  flagOn: boolean,
): StoredPeriod[] {
  if (!flagOn) return [];
  return (periods ?? []).map((p) => ({
    idx: p.index,
    startMs: p.startMs,
    endMs: p.endMs,
    source: p.source === "spec" ? "coach" : "detected",
    confidence: p.confidence,
  }));
}

/** The per-player numbers kept: our side's tracks only (opponents and referees keep none), flag on only. */
export function keptPeriodMetrics(
  result: Pick<VideoResultV1, "periodMetrics">,
  ours: ReadonlySet<string>,
  flagOn: boolean,
): VideoPeriodMetricV1[] {
  if (!flagOn) return [];
  return (result.periodMetrics ?? []).filter((m) => ours.has(m.trackId));
}

// --- the coach's edit of an event --------------------------------------------------------------

export interface EventDetailInput {
  setPiece?: unknown;
  outcome?: unknown;
  receiverTrackId?: unknown;
}

/** Whether a value is one of a closed list (no cast: the list is searched). */
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  list.some((x) => x === v);

/**
 * Why a kind and its match-data fields don't fit, or null. A set piece names its type and only a
 * set piece has one; a pass is complete or incomplete, a set piece retained, lost or shot, and no
 * other kind has an outcome; only a pass has a receiver, and an incomplete pass has none (the other
 * side stays anonymous). Whether the receiver is one of our tracks is the endpoint's check.
 */
export function eventDetailReason(kind: string, d: EventDetailInput): string | null {
  const has = (v: unknown) => v !== null && v !== undefined;
  if (has(d.setPiece)) {
    if (kind !== "set_piece") return "Only a set piece has a type";
    if (!oneOf(VIDEO_SET_PIECE_TYPES, d.setPiece))
      return `setPiece must be one of ${VIDEO_SET_PIECE_TYPES.join(", ")}`;
  } else if (kind === "set_piece") return "A set piece names its type";
  if (has(d.outcome)) {
    if (!oneOf(VIDEO_EVENT_OUTCOMES, d.outcome))
      return `outcome must be one of ${VIDEO_EVENT_OUTCOMES.join(", ")}`;
    const passOutcome = oneOf(VIDEO_PASS_OUTCOMES, d.outcome);
    if (kind === "pass" && !passOutcome) return "A pass is complete or incomplete";
    if (kind === "set_piece" && passOutcome) return "A set piece is retained, lost or shot";
    if (kind !== "pass" && kind !== "set_piece") return "Only a pass or a set piece has an outcome";
  }
  if (has(d.receiverTrackId)) {
    if (kind !== "pass") return "Only a pass has a receiver";
    if (d.outcome === "incomplete") return "An incomplete pass has no receiver";
    if (typeof d.receiverTrackId !== "string") return "receiverTrackId must be text or null";
  }
  return null;
}

// --- periods the coach marks -------------------------------------------------------------------

interface Mark {
  startMs: number;
  endMs: number;
}

const isMark = (m: unknown): m is Mark =>
  typeof m === "object" &&
  m !== null &&
  "startMs" in m &&
  "endMs" in m &&
  typeof m.startMs === "number" &&
  typeof m.endMs === "number";

/** Why a coach's period marks can't be used (the domain's rule), or null. */
export function periodMarksReason(
  marks: unknown,
  durationS: number | null | undefined,
): string | null {
  if (!Array.isArray(marks)) return "periods must be a list";
  const list: Mark[] = [];
  for (const m of marks) {
    if (!isMark(m)) return "A period has startMs and endMs";
    list.push({ startMs: m.startMs, endMs: m.endMs });
  }
  return videoPeriodsReason(list, durationS);
}

// --- reads -------------------------------------------------------------------------------------

/** One event's side as the academy reads it (ours / theirs / unknown), or null when it has none. */
export const sideWord = (side: string | null | undefined, ourSide: string): string | null =>
  side == null ? null : videoSideOfUs(side, ourSide);
