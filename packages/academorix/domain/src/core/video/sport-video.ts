/**
 * Video analysis per sport (ADR 0041, w2 detector + stats): the pitch size, the speed thresholds
 * the worker uses for high-speed running and sprints, the involvement radius, the heat map grid and
 * the pitch landmarks a coach can mark for a venue's calibration. Read through `sportVideo(key)`;
 * a sport without its own `video` block gets the generic field defaults. Never branch on a sport's
 * name: ask the registry.
 */
import { sport } from "../sports/sports";
import type { VideoSetPieceType } from "./result-schema";

export interface VideoLandmarkDef {
  /** A stable key (`corner_far_left` …); the apps' catalogs carry the words. */
  key: string;
  /** Position as a share of the pitch length (0 = the left goal line) and width (0 = the far touchline). */
  fx: number;
  fy: number;
  /** Or an absolute offset in metres from the left / right goal line (penalty marks, boxes). */
  dxM?: number;
  /** Offset in metres from the centre line of the width (+ towards the near touchline). */
  dyM?: number;
  /** Measured from the right goal line instead of the left one. */
  fromRight?: boolean;
}

export interface SportVideoConfig {
  /** The standard pitch (metres) used when the academy has no venue calibration. */
  pitch: { lengthM: number; widthM: number };
  /** High-speed running from this speed (m/s). */
  highSpeedMps: number;
  /** A sprint: at least `sprintMinS` seconds at or above this speed (m/s). */
  sprintMps: number;
  sprintMinS: number;
  /** Nearest player within this radius of the ball counts as an involvement (metres). */
  involvementRadiusM: number;
  /** Heat map grid (cells along the length x across the width). */
  heatmap: { cols: number; rows: number };
  /** Landmarks beyond the generic ones (corners, halfway line ends, centre). */
  landmarks?: readonly VideoLandmarkDef[];
}

/**
 * What the pipeline can add for a sport beyond the numbers every field sport gets (ACA-2829),
 * read through `sportMatchData(key)`. A sport that leaves a part out gets none of that data: the
 * analytics boards show "needs the pipeline" for it instead of an empty chart.
 */
export interface SportVideoMatchData {
  /**
   * The periods the sport plays: how many (halves 2, quarters 4) and the usual length in minutes.
   * A hint for the worker's break finding and for a coach marking them, never forced.
   */
  periods: { count: number; minutes: number | null };
  /** The set pieces the pipeline looks for; empty: the sport has no set-piece rule. */
  setPieces: readonly VideoSetPieceType[];
  /** Set-piece geometry in metres, from the sport's rules (scaled down by the worker on a small pitch). */
  setPieceGeometry?: {
    /** The penalty mark's distance from the goal line. */
    penaltyMarkM: number;
    /** The goal area's depth from the goal line and half its width. */
    goalAreaDepthM: number;
    goalAreaHalfWidthM: number;
  };
  /**
   * Pressing: a defender within `radiusM` of the ball carrier counts as closing down; at least
   * `minPressers` of them for `minS` seconds is a press. Absent: the sport has no pressing rule.
   */
  press?: { radiusM: number; minS: number; minPressers: number };
  /** Tag suggestions for a coach (stable keys; the words come from the apps' catalogs). */
  tagPresets: readonly { key: string; colour: VideoTagColour }[];
}

/** The HeroUI colour a tag is drawn in (never a hex value: the theme decides). */
export const VIDEO_TAG_COLOURS = ["default", "accent", "success", "warning", "danger"] as const;
export type VideoTagColour = (typeof VIDEO_TAG_COLOURS)[number];

/** Every rectangular field has these (corners, the halfway line's ends, the centre). */
export const VIDEO_BASE_LANDMARKS: readonly VideoLandmarkDef[] = [
  { key: "corner_far_left", fx: 0, fy: 0 },
  { key: "corner_far_right", fx: 1, fy: 0 },
  { key: "corner_near_right", fx: 1, fy: 1 },
  { key: "corner_near_left", fx: 0, fy: 1 },
  { key: "halfway_far", fx: 0.5, fy: 0 },
  { key: "halfway_near", fx: 0.5, fy: 1 },
  { key: "centre_spot", fx: 0.5, fy: 0.5 },
];

/** Generic outdoor field defaults (a sport without its own `video` block). */
export const VIDEO_DEFAULT_CONFIG: SportVideoConfig = {
  pitch: { lengthM: 60, widthM: 40 },
  highSpeedMps: 5.5,
  sprintMps: 7.0,
  sprintMinS: 1.0,
  involvementRadiusM: 1.5,
  heatmap: { cols: 12, rows: 8 },
};

/** The sport's video settings (its own block, or the generic defaults). */
export function sportVideo(key: string | null | undefined): SportVideoConfig {
  return sport(key).video ?? VIDEO_DEFAULT_CONFIG;
}

/** What a sport with no match-data rules of its own gets: two periods as a hint, nothing else. */
export const VIDEO_DEFAULT_MATCH_DATA: SportVideoMatchData = {
  periods: { count: 2, minutes: null },
  setPieces: [],
  tagPresets: [
    { key: "good_play", colour: "success" },
    { key: "to_work_on", colour: "warning" },
    { key: "key_moment", colour: "accent" },
  ],
};

/** The sport's match-data rules (its own, or the generic ones). */
export function sportMatchData(key: string | null | undefined): SportVideoMatchData {
  return sport(key).videoMatchData ?? VIDEO_DEFAULT_MATCH_DATA;
}

export interface VideoLandmark {
  key: string;
  xM: number;
  yM: number;
}

/** The landmarks a coach can mark for this sport, in metres on the given (or standard) pitch. */
export function videoLandmarks(
  key: string | null | undefined,
  pitch?: { lengthM: number; widthM: number },
): VideoLandmark[] {
  const cfg = sportVideo(key);
  const p = pitch ?? cfg.pitch;
  const round = (n: number) => Math.round(n * 100) / 100;
  return [...VIDEO_BASE_LANDMARKS, ...(cfg.landmarks ?? [])].map((l) => {
    let x = l.fx * p.lengthM;
    let y = l.fy * p.widthM;
    if (l.dxM !== undefined) x = l.fromRight ? p.lengthM - l.dxM : l.dxM;
    if (l.dyM !== undefined) y = p.widthM / 2 + l.dyM;
    return { key: l.key, xM: round(x), yM: round(y) };
  });
}

/** One marked point: a landmark and where it sits in the video (0..1 of the frame). */
export interface VideoCalibrationPoint {
  landmark: string;
  u: number;
  v: number;
}

export const VIDEO_CALIBRATION_MIN_POINTS = 4;
/** Football defines 13 landmarks: the cap is only a bound on the input, above any sport's list. */
export const VIDEO_CALIBRATION_MAX_POINTS = 16;

/**
 * Why a calibration can't be used, or null. At least four distinct landmarks of the sport, inside
 * the frame, no three of the first four on one line (in the video or on the pitch), so the
 * homography the worker solves is well defined.
 */
export function checkVideoCalibration(
  sportKey: string | null | undefined,
  points: readonly VideoCalibrationPoint[],
  pitch?: { lengthM: number; widthM: number },
): string | null {
  if (points.length < VIDEO_CALIBRATION_MIN_POINTS) return "Mark at least four landmarks";
  if (points.length > VIDEO_CALIBRATION_MAX_POINTS) return "Mark at most sixteen landmarks";
  const known = new Map(videoLandmarks(sportKey, pitch).map((l) => [l.key, l]));
  const seen = new Set<string>();
  for (const p of points) {
    if (!known.has(p.landmark)) return "Unknown landmark";
    if (seen.has(p.landmark)) return "Each landmark once";
    seen.add(p.landmark);
    if (!(p.u >= 0 && p.u <= 1 && p.v >= 0 && p.v <= 1)) return "A point is outside the video";
  }
  const img = points.map((p) => [p.u, p.v] as const);
  const pit = points.map((p) => {
    const l = known.get(p.landmark)!;
    return [l.xM, l.yM] as const;
  });
  if (!generalPosition(img, 1e-4) || !generalPosition(pit, 1))
    return "Pick landmarks that are not on one line";
  return null;
}

/** Some four of the points have no three on one line (triangle area above `eps`). */
function generalPosition(pts: readonly (readonly [number, number])[], eps: number): boolean {
  const area = (a: readonly number[], b: readonly number[], c: readonly number[]) =>
    Math.abs((b[0]! - a[0]!) * (c[1]! - a[1]!) - (c[0]! - a[0]!) * (b[1]! - a[1]!)) / 2;
  const n = pts.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++)
        for (let l = k + 1; l < n; l++) {
          const q = [pts[i]!, pts[j]!, pts[k]!, pts[l]!];
          if (
            area(q[0]!, q[1]!, q[2]!) > eps &&
            area(q[0]!, q[1]!, q[3]!) > eps &&
            area(q[0]!, q[2]!, q[3]!) > eps &&
            area(q[1]!, q[2]!, q[3]!) > eps
          )
            return true;
        }
  return false;
}

/** A venue name as the calibration key: trimmed, lower case, inner spaces collapsed. */
export const videoVenueKey = (venue: string): string =>
  venue.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 120);
