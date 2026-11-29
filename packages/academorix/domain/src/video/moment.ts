/**
 * "Open this moment in Coach Studio" (`video.studioMoment`, AI scope wave 2): from a paused moment
 * of an analysed match, every tracked player and the ball at their pitch positions on a new Coach
 * Studio board. Pure: the service resolves who may see which name, this file only maps positions.
 * No model is involved.
 *
 * - Positions come from the result's sampled paths (`VideoPathV1`): linear between two samples
 *   that both saw the track, else the nearest sample within half a step, else not placed.
 * - Our side's tracks are `player` tokens, the other side's `opponent` tokens (the board's own
 *   team colours), the ball a `ball` token. Referees and tracks of no side are left out.
 * - A token carries an athlete (id + short name) only when the service says so (a coach-confirmed,
 *   consented athlete of our roster); everyone else is their shirt number or a blank token.
 * - The surface is the sport's full-field Studio surface closest in size to the analysed pitch
 *   (`sport(key).studio`), and metres are scaled onto it. A sport without a field board gets none.
 */
import { sport } from "../sports/sports";
import {
  emptyBoardContent,
  type BoardContent,
  type BoardToken,
  type TokenKind,
} from "../studio/schema";
import { SURFACES, type SurfaceId } from "../studio/surfaces";
import { VIDEO_PATH_BALL } from "./result-schema";

/** At most this many tokens fit on a board (the board schema's limit), the ball included. */
export const VIDEO_MOMENT_MAX_TOKENS = 60;

export interface VideoPathSamples {
  trackId: string;
  stepMs: number;
  xy: readonly (number | null)[];
}

export interface VideoPitchPoint {
  xM: number;
  yM: number;
}

const point = (p: VideoPathSamples, i: number): VideoPitchPoint | null => {
  if (i < 0 || 2 * i + 1 >= p.xy.length) return null;
  const x = p.xy[2 * i];
  const y = p.xy[2 * i + 1];
  return x === null || x === undefined || y === null || y === undefined ? null : { xM: x, yM: y };
};

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Where a sampled path was at `tMs`: interpolated between two seen samples, or the nearest one. */
export function videoPositionAt(p: VideoPathSamples, tMs: number): VideoPitchPoint | null {
  if (!(p.stepMs > 0) || !Number.isFinite(tMs) || tMs < 0) return null;
  const k = tMs / p.stepMs;
  const i0 = Math.floor(k);
  const a = point(p, i0);
  const b = point(p, i0 + 1);
  const f = k - i0;
  if (a && b) return { xM: round1(a.xM + (b.xM - a.xM) * f), yM: round1(a.yM + (b.yM - a.yM) * f) };
  const nearest = f < 0.5 ? a : b;
  return nearest ? { xM: round1(nearest.xM), yM: round1(nearest.yM) } : null;
}

export interface VideoMomentTrack {
  trackId: string;
  teamSide: string;
  role: string;
  shirtNumber: number | null;
  /** Set by the service only for a coach-confirmed, consented athlete of our roster. */
  athlete: { id: string; name: string } | null;
}

export interface VideoMomentPlacement {
  kind: Extract<TokenKind, "player" | "opponent" | "ball">;
  trackId: string;
  xM: number;
  yM: number;
  number: number | null;
  athleteId: string | null;
  /** The athlete's short name ("Adam H."); empty for everyone else. */
  label: string;
}

/** "Adam Hassan" → "Adam H." (a board token's short label, at most 24 characters). */
export function videoTokenLabel(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  const first = parts[0]!;
  const last = parts.length > 1 ? ` ${parts[parts.length - 1]![0]!.toUpperCase()}.` : "";
  return `${first}${last}`.slice(0, 24);
}

/**
 * Every placeable track and the ball at `tMs`. `leftOut` counts tracks of a side that were not
 * seen near that moment or did not fit on the board; referees and side-less tracks are not counted.
 */
export function videoMomentPlacements(input: {
  ourSide: string;
  tracks: readonly VideoMomentTrack[];
  paths: readonly VideoPathSamples[];
  tMs: number;
}): { placements: VideoMomentPlacement[]; leftOut: number } {
  const byId = new Map(input.paths.map((p) => [p.trackId, p]));
  const sided = input.tracks.filter(
    (t) => t.role !== "referee" && (t.teamSide === "home" || t.teamSide === "away"),
  );
  // Ours first, then theirs, each in track order (stable ids on the board).
  const order = (t: VideoMomentTrack) => (t.teamSide === input.ourSide ? 0 : 1);
  sided.sort(
    (x, y) => order(x) - order(y) || Number(x.trackId.slice(1)) - Number(y.trackId.slice(1)),
  );
  const ballPath = byId.get(VIDEO_PATH_BALL);
  const ball = ballPath ? videoPositionAt(ballPath, input.tMs) : null;
  const room = VIDEO_MOMENT_MAX_TOKENS - (ball ? 1 : 0);
  const placements: VideoMomentPlacement[] = [];
  let leftOut = 0;
  for (const t of sided) {
    const path = byId.get(t.trackId);
    const at = path ? videoPositionAt(path, input.tMs) : null;
    if (!at || placements.length >= room) {
      leftOut++;
      continue;
    }
    const ours = t.teamSide === input.ourSide;
    placements.push({
      kind: ours ? "player" : "opponent",
      trackId: t.trackId,
      xM: at.xM,
      yM: at.yM,
      number: t.shirtNumber,
      athleteId: ours && t.athlete ? t.athlete.id : null,
      label: ours && t.athlete ? videoTokenLabel(t.athlete.name) : "",
    });
  }
  if (ball)
    placements.push({
      kind: "ball",
      trackId: VIDEO_PATH_BALL,
      xM: ball.xM,
      yM: ball.yM,
      number: null,
      athleteId: null,
      label: "",
    });
  return { placements, leftOut };
}

/** The sport's full-field Studio surface closest in size to the pitch, or null (no field board). */
export function videoMomentSurface(
  sportKey: string,
  pitch: { lengthM: number; widthM: number },
): SurfaceId | null {
  const cfg = sport(sportKey).studio;
  if (cfg.mode !== "field") return null;
  let best: SurfaceId | null = null;
  let bestErr = Infinity;
  for (const id of cfg.surfaces) {
    const s = SURFACES[id];
    // A half or third pitch shows only part of the field: never a whole-match moment.
    if (s.viewBox.w < s.field.w || s.viewBox.h < s.field.h) continue;
    const err =
      Math.abs(s.field.w - pitch.lengthM) / pitch.lengthM +
      Math.abs(s.field.h - pitch.widthM) / pitch.widthM;
    if (err < bestErr) {
      best = id;
      bestErr = err;
    }
  }
  return best;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The new board's content: the placements scaled from the analysed pitch onto the surface's field
 * (metres; clamped into the surface's view), one token each on the players layer. Null when the
 * sport has no field board.
 */
export function videoMomentBoard(input: {
  sportKey: string;
  pitch: { lengthM: number; widthM: number };
  placements: readonly VideoMomentPlacement[];
}): { surfaceId: SurfaceId; content: BoardContent } | null {
  const surfaceId = videoMomentSurface(input.sportKey, input.pitch);
  if (!surfaceId) return null;
  const s = SURFACES[surfaceId];
  const content = emptyBoardContent("field", surfaceId);
  const sx = s.field.w / input.pitch.lengthM;
  const sy = s.field.h / input.pitch.widthM;
  const v = s.viewBox;
  content.tokens = input.placements.slice(0, VIDEO_MOMENT_MAX_TOKENS).map((p): BoardToken => ({
    id: `vm_${p.trackId}`,
    layerId: "players",
    kind: p.kind,
    athleteId: (p.athleteId ?? null) as BoardToken["athleteId"],
    label: p.label.slice(0, 24),
    number: p.number,
    role: null,
    slotId: null,
    x: Math.round(clamp(s.field.x + p.xM * sx, v.x, v.x + v.w) * 100) / 100,
    y: Math.round(clamp(s.field.y + p.yM * sy, v.y, v.y + v.h) * 100) / 100,
    note: null,
  }));
  return { surfaceId, content };
}

/** A clip around a moment: from `padMs` before to `padMs` after, inside the video. */
export function videoClipRange(
  tMs: number,
  durationS: number | null,
  padMs = 5000,
): { fromMs: number; toMs: number } {
  const end = durationS && durationS > 0 ? durationS * 1000 : Number.POSITIVE_INFINITY;
  const fromMs = Math.max(0, Math.round(tMs - padMs));
  const toMs = Math.min(end, Math.round(tMs + padMs));
  return { fromMs, toMs: Math.max(fromMs, toMs) };
}

/** "mm:ss" (or "h:mm:ss") of a time in the match video. */
export function videoClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${String(m).padStart(2, "0")}:${sec}`;
}
