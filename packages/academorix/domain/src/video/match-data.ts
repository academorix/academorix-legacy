/**
 * Match data from video (`video.analysis.matchData`, ACA-2829, Vision plan sections 3 to 5 and 8):
 * what the match analytics need beyond the four first events and eight numbers.
 *
 * What the pipeline adds, each with its confidence and a review state:
 *
 * - a pass's receiver, end point, direction and outcome;
 * - the acting team's side on every event (ours / theirs), so a figure splits us against them;
 * - periods (halves, quarters) and the per-player numbers for each of them;
 * - pressing (`press` events) and set pieces (`set_piece` events);
 * - goals and saves (G-10, goals-saves.ts: already built, a coach confirms them);
 * - coach tags on a moment and clip playlists built from them.
 *
 * What it never adds: xG (no model with measured error exists), a frame, a crop, a face or an
 * image embedding. Identity stays a shirt number plus a coach's confirmation, only a consented
 * athlete has a number, an opponent is anonymous (no track, no receiver). Every rule below is pure:
 * the worker computes the data, the service stores and reads it, and these functions only say what
 * the data means.
 */
import { VIDEO_FAMILY_CONFIDENCE, type VideoSetPieceType } from "./result-schema";
import { videoIsHeuristic, videoNeedsCoachConfirm } from "./goals-saves";
import { sportMatchData, VIDEO_TAG_COLOURS, type VideoTagColour } from "./sport-video";

/** The tenant flag behind all of it: off in production until the Vision pilot's real runner. */
export const VIDEO_MATCH_DATA_FLAG = "video.analysis.matchData";

// --- review state ------------------------------------------------------------------------------

/**
 * Where an event stands with the review: `confirmed` (a coach added or corrected it: confidence
 * 1), `needs_review` (a guess a coach must confirm: a goal, save, press or set piece, or anything
 * below the family floor, in the event or in its match-data detail), `detected` (found by the run,
 * at or above the floor, nobody has touched it yet).
 */
export const VIDEO_REVIEW_STATES = ["confirmed", "needs_review", "detected"] as const;
export type VideoReviewState = (typeof VIDEO_REVIEW_STATES)[number];

export interface ReviewableEvent {
  kind: string;
  /** detected | coach_corrected | coach_added */
  source: string;
  confidence: number;
  /** The confidence of the match-data fields, when the event has any. */
  detailConfidence?: number | null;
}

export function videoReviewState(e: ReviewableEvent): VideoReviewState {
  if (e.source !== "detected") return "confirmed";
  if (videoNeedsCoachConfirm(e.kind) || videoIsHeuristic(e.kind)) return "needs_review";
  if (e.confidence < VIDEO_FAMILY_CONFIDENCE) return "needs_review";
  if (e.detailConfidence != null && e.detailConfidence < VIDEO_FAMILY_CONFIDENCE)
    return "needs_review";
  return "detected";
}

// --- sides -------------------------------------------------------------------------------------

/** An event's side as the academy reads it: our team, the opponent, or not known. */
export const VIDEO_SIDES_OF_US = ["ours", "theirs", "unknown"] as const;
export type VideoSideOfUs = (typeof VIDEO_SIDES_OF_US)[number];

/**
 * The worker's side word (home / away / unknown) as ours / theirs given our side in the fixture. A
 * referee or a track with no side is `unknown`: it is never counted for either team.
 */
export function videoSideOfUs(
  side: string | null | undefined,
  ourSide: string | null | undefined,
): VideoSideOfUs {
  if (side !== "home" && side !== "away") return "unknown";
  if (ourSide !== "home" && ourSide !== "away") return "unknown";
  return side === ourSide ? "ours" : "theirs";
}

// --- periods -----------------------------------------------------------------------------------

/** A period as the service stores and reads it: video time in milliseconds. */
export interface VideoPeriodSpan {
  index: number;
  startMs: number;
  endMs: number;
}

/**
 * The period a moment of the video falls in (1-based), or null between periods (the break) or
 * with none marked. A boundary belongs to the period that starts there.
 */
export function videoPeriodAt(periods: readonly VideoPeriodSpan[], tMs: number): number | null {
  for (const p of periods) if (tMs >= p.startMs && tMs < p.endMs) return p.index;
  const last = periods.at(-1);
  return last && tMs === last.endMs ? last.index : null;
}

/** Why a coach's period marks can't be used, or null: in order, inside the video, no overlap. */
export function videoPeriodsReason(
  periods: readonly Pick<VideoPeriodSpan, "startMs" | "endMs">[],
  durationS: number | null | undefined,
): string | null {
  if (periods.length < 1) return "Mark at least one period";
  if (periods.length > 8) return "A match holds at most eight periods";
  let prevEnd = 0;
  for (const p of periods) {
    if (!Number.isInteger(p.startMs) || !Number.isInteger(p.endMs) || p.startMs < 0)
      return "A period's times are whole milliseconds from the start of the video";
    if (p.endMs <= p.startMs) return "A period ends after it starts";
    if (p.startMs < prevEnd) return "Periods are in order and do not overlap";
    if (durationS != null && p.endMs > durationS * 1000)
      return "A period runs past the end of the video";
    prevEnd = p.endMs;
  }
  return null;
}

// --- passes ------------------------------------------------------------------------------------

/** A pass's length in metres from its start and end points. */
export function videoPassLengthM(
  start: { xM: number; yM: number },
  end: { endXM: number; endYM: number },
): number {
  return Math.round(Math.hypot(end.endXM - start.xM, end.endYM - start.yM) * 10) / 10;
}

/**
 * Forward, backward or lateral against the direction a team attacks (+1 towards the high-x goal
 * line, -1 towards x = 0). A pass moves forward or backward when the gain along the pitch is at
 * least `minGainM`; otherwise it is lateral. Null when the attacking direction is not known: a
 * direction is never guessed.
 */
export function videoPassDirection(
  startXM: number,
  endXM: number,
  attack: 1 | -1 | null,
  minGainM = 3,
): "forward" | "backward" | "lateral" | null {
  if (attack === null) return null;
  const gain = (endXM - startXM) * attack;
  if (gain >= minGainM) return "forward";
  if (gain <= -minGainM) return "backward";
  return "lateral";
}

// --- what the pipeline produces, by sport ------------------------------------------------------

/** What the analytics boards may draw for a sport: produced by the pipeline, or "needs the pipeline". */
export interface VideoMatchDataSupport {
  /** Pass receiver, end point, direction, outcome (field sports with a calibrated pitch). */
  passDetail: boolean;
  /** Ours / theirs on every event. */
  side: boolean;
  /** Halves / quarters, and the numbers per period. */
  periods: { count: number; minutes: number | null };
  /** Pressing events: only a sport with a pressing rule. */
  press: boolean;
  /** The set pieces looked for; empty: none. */
  setPieces: readonly VideoSetPieceType[];
  /** Goals and saves: a coach's word on a guess (goals-saves.ts). */
  goalsSaves: boolean;
  /** Coach tags and clip playlists. */
  tags: boolean;
  /** Expected goals is never produced: no model with measured error exists (Vision plan section 4). */
  expectedGoals: false;
}

export function videoMatchDataSupport(sportKey: string | null | undefined): VideoMatchDataSupport {
  const md = sportMatchData(sportKey);
  return {
    passDetail: true,
    side: true,
    periods: md.periods,
    press: md.press !== undefined,
    setPieces: md.setPieces,
    goalsSaves: true,
    tags: true,
    expectedGoals: false,
  };
}

// --- coach tags and clip playlists -------------------------------------------------------------

export const VIDEO_TAG_NAME_MAX = 40;
export const VIDEO_TAG_NOTE_MAX = 200;
export const VIDEO_PLAYLIST_TITLE_MAX = 60;
/** A tagged moment is a clip window of this length (milliseconds). */
export const VIDEO_MARK_MIN_MS = 1_000;
export const VIDEO_MARK_MAX_MS = 60_000;
export const VIDEO_MARK_DEFAULT_MS = 10_000;
/** What one academy keeps per sport, per match and per playlist (bounds on the input). */
export const VIDEO_TAGS_MAX_PER_SPORT = 40;
export const VIDEO_MARKS_MAX_PER_MATCH = 500;
export const VIDEO_PLAYLISTS_MAX_PER_MATCH = 20;
export const VIDEO_PLAYLIST_MAX_ITEMS = 50;

/** Whether the text holds a control character (anything below a space, or DEL); newlines and tabs are counted too. */
function hasControl(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 32 || c === 127) return true;
  }
  return false;
}

/** A tag's name: 1 to 40 characters, no control characters. */
export function videoTagNameReason(name: unknown): string | null {
  if (typeof name !== "string") return "A tag needs a name";
  const n = name.trim();
  if (n.length < 1) return "A tag needs a name";
  if (n.length > VIDEO_TAG_NAME_MAX)
    return `A tag name is at most ${VIDEO_TAG_NAME_MAX} characters`;
  if (hasControl(n)) return "A tag name is plain text";
  return null;
}

/** A tag, mark or playlist note: at most 200 characters, plain text. */
export function videoTagNoteReason(note: unknown): string | null {
  if (note === null || note === undefined) return null;
  if (typeof note !== "string") return "A note is text";
  if (note.length > VIDEO_TAG_NOTE_MAX) return `A note is at most ${VIDEO_TAG_NOTE_MAX} characters`;
  if (hasControl(note.replace(/[\n\t]/g, " "))) return "A note is plain text";
  return null;
}

export function videoPlaylistTitleReason(title: unknown): string | null {
  if (typeof title !== "string" || title.trim().length < 1) return "A playlist needs a title";
  if (title.trim().length > VIDEO_PLAYLIST_TITLE_MAX)
    return `A title is at most ${VIDEO_PLAYLIST_TITLE_MAX} characters`;
  if (hasControl(title)) return "A title is plain text";
  return null;
}

export function videoTagColourReason(colour: unknown): string | null {
  return typeof colour === "string" && (VIDEO_TAG_COLOURS as readonly string[]).includes(colour)
    ? null
    : `colour must be one of ${VIDEO_TAG_COLOURS.join(", ")}`;
}

/** A preset key of the sport (the suggestions `sportMatchData(key).tagPresets` lists), or null. */
export function videoTagPreset(
  sportKey: string | null | undefined,
  presetKey: string,
): { key: string; colour: VideoTagColour } | null {
  return sportMatchData(sportKey).tagPresets.find((p) => p.key === presetKey) ?? null;
}

/** A tagged moment's clip window: whole milliseconds, 1 to 60 seconds, inside the video when its length is known. */
export function videoMarkWindowReason(
  tMs: unknown,
  durationMs: unknown,
  videoDurationS: number | null | undefined,
): string | null {
  if (typeof tMs !== "number" || !Number.isInteger(tMs) || tMs < 0)
    return "tMs must be a whole number of milliseconds, 0 or more";
  if (typeof durationMs !== "number" || !Number.isInteger(durationMs))
    return "durationMs must be a whole number of milliseconds";
  if (durationMs < VIDEO_MARK_MIN_MS || durationMs > VIDEO_MARK_MAX_MS)
    return "A clip is between 1 and 60 seconds";
  if (videoDurationS != null && tMs > videoDurationS * 1000)
    return "The time is after the end of the video";
  return null;
}
