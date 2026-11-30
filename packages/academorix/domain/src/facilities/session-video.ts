/**
 * Cameras 2 (ACA-2831; board VenueCameras "sees 78% of the pitch"): the pure rules that turn a recorded session into
 * its match video. No I/O here; the facilities service files the session, the console words the share.
 *
 *  - When a recorded session ends, its recording is copied into the private video bucket in the region and filed as
 *    that session's match video; the video analysis pipeline then runs on it exactly as on an uploaded file. A
 *    session is filed once the recording has settled: SESSION_VIDEO_SETTLE_MS after its end, nothing still recording
 *    it, and no recorder still holding files to upload (an offline recorder gets SESSION_VIDEO_WAIT_MAX_MS).
 *  - One camera's recording becomes the match video (`pickSessionSource`): the camera that recorded the most of the
 *    session, then the one that sees the most of the pitch.
 *  - The raw video is kept 30 days from when it was recorded, never longer because it was copied late.
 *  - How much of the pitch a camera sees (`cameraPitchShare`) comes from its pitch marks: the landmarks of the sport
 *    (`videoLandmarks`, so every sport through `sport()`) marked on its picture. The picture's frame is projected onto
 *    the pitch through the homography the marks define and clipped to the pitch; the share is the part of the pitch's
 *    area inside it.
 */

import { RECORDING_RETENTION_DAYS } from "./recorder";
import {
  checkVideoCalibration,
  sportVideo,
  videoLandmarks,
  type VideoCalibrationPoint,
} from "../video/sport-video";

/** A session is filed no sooner than this after it ends (the last pieces of the recording land). */
export const SESSION_VIDEO_SETTLE_MS = 10 * 60_000;

/** A recorder that still holds files of the session is waited for this long after the end, then the rest is filed. */
export const SESSION_VIDEO_WAIT_MAX_MS = 24 * 60 * 60_000;

/** A filing that failed (the copy, a service briefly down) is tried again at most this many times. */
export const SESSION_VIDEO_MAX_ATTEMPTS = 8;

/** A camera that sees at least this share of the pitch sees all of it (the marks are a person's clicks). */
export const PITCH_SHARE_WHOLE = 0.98;

/** Marks whose fit misses a landmark by more than this share of the pitch's size are not used. */
export const PITCH_FIT_MAX_ERROR = 0.05;

const DAY = 86_400_000;

/** Where a session's recording comes from: the venue recorder's files, or a camera that streams itself. */
export type SessionVideoSourceKind = "recorder" | "stream";

/** What a filing ended as (a word, never a name). */
export type SessionVideoState =
  | "waiting"
  | "filed"
  | "not_a_match"
  | "has_video"
  | "no_recording"
  | "held"
  | "gave_up";

/** One camera's recording of a session, as the facilities service sees it. */
export interface SessionVideoSource {
  cameraId: string;
  kind: SessionVideoSourceKind;
  /** When its recording started and ended (ms). */
  startedAt: number;
  endedAt: number;
  /** How much of the pitch it sees (0 to 1), or null when its pitch is not marked. */
  pitchShare: number | null;
}

export interface SessionVideoReadinessInput {
  now: number;
  /** The session's end (ms). */
  sessionEndsAt: number;
  /** A camera is still recording the session (a window open, a recorder still uploading a file). */
  stillRecording: boolean;
  /** A recorder that recorded the session still holds files it has not uploaded. */
  pendingUploads: boolean;
  /** How many cameras have a recording of the session ready to copy. */
  sources: number;
}

/** wait: not yet; file: copy and file it now; nothing: no camera recorded the session. */
export type SessionVideoReadiness = "wait" | "file" | "nothing";

/** Whether a session's recording can be filed now (pure). */
export function sessionVideoReadiness(i: SessionVideoReadinessInput): SessionVideoReadiness {
  if (i.now < i.sessionEndsAt + SESSION_VIDEO_SETTLE_MS) return "wait";
  const waitedOut = i.now >= i.sessionEndsAt + SESSION_VIDEO_WAIT_MAX_MS;
  if ((i.stillRecording || i.pendingUploads) && !waitedOut) return "wait";
  return i.sources > 0 ? "file" : "nothing";
}

/** The minutes a recording covers, to the nearest minute (a few seconds of difference never decide). */
const coveredMinutes = (s: SessionVideoSource): number =>
  Math.round(Math.max(0, s.endedAt - s.startedAt) / 60_000);

/**
 * The camera whose recording becomes the match video: the most of the session recorded (whole minutes), then the
 * most of the pitch seen (a camera with no marks after any marked one), then the earliest start, then the camera id
 * (so the same inputs always give the same answer). Null when there is none.
 */
export function pickSessionSource(
  sources: readonly SessionVideoSource[],
): SessionVideoSource | null {
  let best: SessionVideoSource | null = null;
  for (const s of sources) {
    if (!best || compareSources(s, best) < 0) best = s;
  }
  return best;
}

function compareSources(a: SessionVideoSource, b: SessionVideoSource): number {
  const minutes = coveredMinutes(b) - coveredMinutes(a);
  if (minutes !== 0) return minutes;
  const share = (b.pitchShare ?? -1) - (a.pitchShare ?? -1);
  if (share !== 0) return share;
  if (a.startedAt !== b.startedAt) return a.startedAt - b.startedAt;
  return a.cameraId < b.cameraId ? -1 : a.cameraId > b.cameraId ? 1 : 0;
}

/** The match video's raw copy goes 30 days after the recording started (the video rule), however late it was copied. */
export function sessionVideoRetainUntil(recordedAt: number): number {
  return recordedAt + RECORDING_RETENTION_DAYS * DAY;
}

/** When a failed filing is tried again: 5 minutes, doubling, at most 6 hours apart. */
export function sessionVideoRetryAt(attempts: number, now: number): number {
  const n = Math.max(0, Math.min(attempts, 10));
  return now + Math.min(5 * 60_000 * 2 ** n, 6 * 60 * 60_000);
}

/** The share as a whole percent for the words ("sees 78% of the pitch"). */
export function pitchSharePercent(share: number): number {
  if (!Number.isFinite(share)) return 0;
  return Math.round(Math.min(Math.max(share, 0), 1) * 100);
}

/** Whether a camera sees the whole pitch (its words then say nothing about a part). */
export const seesWholePitch = (share: number): boolean => share >= PITCH_SHARE_WHOLE;

// --- How much of the pitch a camera sees ------------------------------------------------------------------------------

type Pt = { x: number; y: number };

/**
 * How much of the pitch (0 to 1, three decimals) a camera sees, from its pitch marks: the sport's landmarks marked on
 * its picture (u, v as shares of the frame). Null when the marks can't be used: fewer than four, unknown or repeated
 * landmarks, three on one line, or a fit that misses a landmark by more than PITCH_FIT_MAX_ERROR of the pitch.
 */
export function cameraPitchShare(
  sportKey: string | null | undefined,
  points: readonly VideoCalibrationPoint[],
  pitch?: { lengthM: number; widthM: number },
): number | null {
  if (checkVideoCalibration(sportKey, points, pitch) !== null) return null;
  const size = pitch ?? sportVideo(sportKey).pitch;
  const marks = videoLandmarks(sportKey, size);
  const { lengthM, widthM } = size;
  if (!(lengthM > 0 && widthM > 0)) return null;
  const at = new Map(marks.map((m) => [m.key, m]));
  const pairs: { img: Pt; field: Pt }[] = [];
  for (const p of points) {
    const m = at.get(p.landmark);
    if (!m) return null;
    // The pitch in shares of its length and width: the unit square.
    pairs.push({ img: { x: p.u, y: p.v }, field: { x: m.xM / lengthM, y: m.yM / widthM } });
  }
  const h = fitHomography(pairs);
  if (!h) return null;
  for (const pair of pairs) {
    const q = project(h, pair.img);
    if (!q || Math.hypot(q.x - pair.field.x, q.y - pair.field.y) > PITCH_FIT_MAX_ERROR) return null;
  }
  // The side of the horizon the marks are on: the ground the camera sees is where the projection's denominator
  // has their sign.
  const first = pairs[0];
  if (!first) return null;
  const sign = Math.sign(denominator(h, first.img));
  if (sign === 0 || pairs.some((pair) => Math.sign(denominator(h, pair.img)) !== sign)) return null;
  const frame: Pt[] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const ground = clipHalfPlane(frame, (p) => sign * denominator(h, p) - 1e-6);
  const onPitch: Pt[] = [];
  for (const p of ground) {
    const q = project(h, p);
    if (!q) return null;
    onPitch.push(q);
  }
  const seen = clipToUnitSquare(onPitch);
  const share = Math.abs(area(seen));
  return Math.round(Math.min(Math.max(share, 0), 1) * 1000) / 1000;
}

/** h = [h11 h12 h13 h21 h22 h23 h31 h32], h33 = 1: field = H(img). */
type Homography = readonly [number, number, number, number, number, number, number, number];

const denominator = (h: Homography, p: Pt): number => h[6] * p.x + h[7] * p.y + 1;

function project(h: Homography, p: Pt): Pt | null {
  const w = denominator(h, p);
  if (Math.abs(w) < 1e-12) return null;
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

/** The least-squares homography (direct linear transform, h33 = 1) from the image to the pitch; null when singular. */
function fitHomography(pairs: readonly { img: Pt; field: Pt }[]): Homography | null {
  const rows: number[][] = [];
  const rhs: number[] = [];
  for (const { img, field } of pairs) {
    rows.push([img.x, img.y, 1, 0, 0, 0, -img.x * field.x, -img.y * field.x]);
    rhs.push(field.x);
    rows.push([0, 0, 0, img.x, img.y, 1, -img.x * field.y, -img.y * field.y]);
    rhs.push(field.y);
  }
  // Normal equations (AᵀA) h = Aᵀb, 8 x 8.
  const n = 8;
  const m: number[][] = Array.from({ length: n }, () => Array.from({ length: n + 1 }, () => 0));
  rows.forEach((row, k) => {
    const b = rhs[k] ?? 0;
    for (let i = 0; i < n; i++) {
      const mi = m[i];
      if (!mi) continue;
      const ri = row[i] ?? 0;
      for (let j = 0; j < n; j++) mi[j] = (mi[j] ?? 0) + ri * (row[j] ?? 0);
      mi[n] = (mi[n] ?? 0) + ri * b;
    }
  });
  const x = solve(m, n);
  if (!x) return null;
  const [a, b, c, d, e, f, g, k] = x;
  if (
    a === undefined ||
    b === undefined ||
    c === undefined ||
    d === undefined ||
    e === undefined ||
    f === undefined ||
    g === undefined ||
    k === undefined
  )
    return null;
  return [a, b, c, d, e, f, g, k];
}

/** Gaussian elimination with partial pivoting on an n x (n + 1) augmented matrix; null when singular. */
function solve(m: number[][], n: number): number[] | null {
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++)
      if (Math.abs(m[r]?.[col] ?? 0) > Math.abs(m[pivot]?.[col] ?? 0)) pivot = r;
    const pr = m[pivot];
    const cr = m[col];
    if (!pr || !cr) return null;
    if (Math.abs(pr[col] ?? 0) < 1e-12) return null;
    m[pivot] = cr;
    m[col] = pr;
    const top = pr[col] ?? 1;
    for (let j = col; j <= n; j++) pr[j] = (pr[j] ?? 0) / top;
    for (let r = 0; r < n; r++) {
      const row = m[r];
      if (r === col || !row) continue;
      const factor = row[col] ?? 0;
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) row[j] = (row[j] ?? 0) - factor * (pr[j] ?? 0);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = m[i]?.[n];
    if (v === undefined || !Number.isFinite(v)) return null;
    out.push(v);
  }
  return out;
}

/** Sutherland–Hodgman against one half-plane: keeps the part where `side(p) >= 0`. */
function clipHalfPlane(poly: readonly Pt[], side: (p: Pt) => number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    if (!cur || !prev) continue;
    const sc = side(cur);
    const sp = side(prev);
    if (sc >= 0) {
      if (sp < 0) out.push(cross(prev, cur, sp, sc));
      out.push(cur);
    } else if (sp >= 0) out.push(cross(prev, cur, sp, sc));
  }
  return out;
}

const cross = (a: Pt, b: Pt, sa: number, sb: number): Pt => {
  const t = sa / (sa - sb);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
};

function clipToUnitSquare(poly: readonly Pt[]): Pt[] {
  let out: Pt[] = [...poly];
  out = clipHalfPlane(out, (p) => p.x);
  out = clipHalfPlane(out, (p) => 1 - p.x);
  out = clipHalfPlane(out, (p) => p.y);
  out = clipHalfPlane(out, (p) => 1 - p.y);
  return out;
}

/** Shoelace area (signed). */
function area(poly: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (a && b) s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}
