/**
 * The venue recorder (ACA-2832, Cameras 3; plan "Vision: the full plan" 5c, boards VenueCameraAdd "Pair a
 * recorder" and VenueCameras; DPIA addendum `apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md`): the pure
 * rules the facilities service and the console share. No I/O here.
 *
 *  - A recorder pairs with ONE venue of one academy through a one-time code that works for 10 minutes and once.
 *  - It records only a booked session in a camera's space that has recording switched on, and only while it holds
 *    an arm lease the server gave when the consent gate (`recordingGate`) armed.
 *  - Every upload is decided again on the server (`recordingUploadDecision`): `upload`, `discard` (the box deletes
 *    the file) or `later` (the server could not read something: the file stays in the box's buffer).
 */

import type { CameraSession, RecordingGateDecision } from "./cameras";

/** How long a pairing code works. */
export const PAIRING_CODE_TTL_MS = 10 * 60_000;

/**
 * The letters of a pairing code: capitals and digits that can't be mistaken for one another on a small screen
 * (no 0/O, 1/I/L, 2/Z, 5/S, 8/B). 25 symbols, 6 of them: about 2.4 × 10⁸ codes, live for 10 minutes, once.
 */
export const PAIRING_CODE_ALPHABET = "ACDEFGHJKMNPQRTUVWXY34679";

/** Symbols in a code (shown as two groups of three: K7M-4Q9). */
export const PAIRING_CODE_LENGTH = 6;

/** The code as people read it: "K7M4Q9" → "K7M-4Q9". */
export function formatPairingCode(code: string): string {
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}

/**
 * What someone typed, as the stored form: capitals, no spaces or dashes; null when it can't be a code (wrong length
 * or a symbol outside the alphabet). Lower case is accepted.
 */
export function normalisePairingCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.replace(/[\s-]/g, "").toUpperCase();
  if (s.length !== PAIRING_CODE_LENGTH) return null;
  for (const ch of s) if (!PAIRING_CODE_ALPHABET.includes(ch)) return null;
  return s;
}

/**
 * A code from `PAIRING_CODE_LENGTH` random integers in [0, alphabet length): the caller passes a CSPRNG
 * (`crypto.randomInt`), so this stays pure and testable.
 */
export function pairingCodeFrom(randomIndex: (max: number) => number): string {
  let s = "";
  for (let i = 0; i < PAIRING_CODE_LENGTH; i++) {
    const n = randomIndex(PAIRING_CODE_ALPHABET.length);
    s += PAIRING_CODE_ALPHABET.charAt(
      Math.min(Math.max(0, Math.floor(n)), PAIRING_CODE_ALPHABET.length - 1),
    );
  }
  return s;
}

/** Where a pairing code stands, as the console's "Pair a recorder" steps show it. */
export type PairingCodeState = "waiting" | "paired" | "expired" | "cancelled";

export interface PairingCodeFacts {
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
}

/** The state of a code at `now` (ms). Paired wins over expired: a code used in time stays paired. */
export function pairingCodeState(c: PairingCodeFacts, now: number): PairingCodeState {
  if (c.usedAt) return "paired";
  if (c.revokedAt) return "cancelled";
  if (Date.parse(c.expiresAt) <= now) return "expired";
  return "waiting";
}

/** Whether a recorder may still redeem the code at `now` (ms): unused, not cancelled, not expired. */
export function pairingCodeRedeemable(c: PairingCodeFacts, now: number): boolean {
  return pairingCodeState(c, now) === "waiting";
}

/** Whole seconds a waiting code has left (0 once it can't be used). */
export function pairingSecondsLeft(c: PairingCodeFacts, now: number): number {
  if (!pairingCodeRedeemable(c, now)) return 0;
  return Math.max(0, Math.ceil((Date.parse(c.expiresAt) - now) / 1000));
}

/** The prefix of a recorder's credential (`rec_` + 43 base64url characters of 32 random bytes). */
export const RECORDER_CREDENTIAL_PREFIX = "rec_";

/** Whether a header value has the shape of a recorder credential (checked before any lookup). */
export function isRecorderCredential(v: unknown): v is string {
  return typeof v === "string" && /^rec_[A-Za-z0-9_-]{43}$/.test(v);
}

/** How often a recorder reports and asks for its schedule. */
export const RECORDER_POLL_SECONDS = 30;

/** A recorder that has not reported for this long is shown offline. */
export const RECORDER_OFFLINE_AFTER_MS = 3 * 60_000;

/** How far ahead a recorder is told its sessions (so it knows them when the internet drops). */
export const RECORDER_HORIZON_MS = 24 * 60 * 60_000;

/** A recording file is at most this long; a longer session is several files. */
export const RECORDING_SEGMENT_MAX_MS = 15 * 60_000;

/** A recording file is at most this large (well under the 8 GB video upload limit). */
export const RECORDING_MAX_BYTES = 4 * 1024 * 1024 * 1024;

/** Raw recordings are kept 30 days, in the cloud and on the box (the video rule). */
export const RECORDING_RETENTION_DAYS = 30;

/** A file may start this early and end this late around its session (camera clocks drift). */
export const RECORDING_SLACK_MS = 2 * 60_000;

/** The most cameras one recorder records. */
export const CAMERAS_PER_RECORDER_MAX = 16;

/** A recorder's or a found camera's name: the academy's own words, 1 to 60 characters. */
export const RECORDER_NAME_MAX = 60;

/** Whether the recorder is online at `now` (ms): it reported within `RECORDER_OFFLINE_AFTER_MS`. */
export function recorderOnline(lastSeenAt: string | null, now: number): boolean {
  if (!lastSeenAt) return false;
  const t = Date.parse(lastSeenAt);
  return Number.isFinite(t) && now - t < RECORDER_OFFLINE_AFTER_MS;
}

/**
 * A recorder camera's state word in the cameras list (state icon + word, never colour alone):
 *  - `unreachable`: its recorder is offline (since the recorder's last report);
 *  - `recording`: the recorder holds a lease for the session running now and the camera gives a picture;
 *  - `offline`: a recorded session runs now and the camera gives no picture (since it stopped, else the start);
 *  - `connected`: the camera gives a picture, nothing is being recorded;
 *  - `idle`: nothing to record now.
 */
export type RecorderCameraState = "recording" | "connected" | "offline" | "idle" | "unreachable";

export interface RecorderCameraStateInput {
  recorderLastSeenAt: string | null;
  /** The camera gave a picture at the recorder's last report; null when it never said. */
  picture: boolean | null;
  /** When the camera stopped giving a picture, if it did. */
  offlineSince: string | null;
  /** A lease is live for the session running now in the camera's space. */
  leased: boolean;
  /** A session with recording switched on runs in the camera's space now. */
  inRecordedSession: boolean;
  sessionStart: string | null;
}

export function recorderCameraState(
  i: RecorderCameraStateInput,
  now: number,
): { state: RecorderCameraState; since: string | null } {
  if (!recorderOnline(i.recorderLastSeenAt, now))
    return { state: "unreachable", since: i.recorderLastSeenAt };
  if (i.leased && i.picture === true) return { state: "recording", since: null };
  if (i.inRecordedSession && i.picture !== true)
    return { state: "offline", since: i.offlineSince ?? i.sessionStart };
  if (i.picture === true) return { state: "connected", since: null };
  return { state: "idle", since: null };
}

/** One recording window a recorder is told about: a camera, a session and its booked times. */
export interface RecorderWindow {
  cameraId: string;
  sessionId: string;
  startsAt: string;
  endsAt: string;
}

/**
 * The windows a recorder must record in [from, from + horizon): for each of its cameras, every booked
 * (not cancelled) session that books the camera's space (or a part of it) and has recording switched on.
 * Sorted by start, then camera, so the answer is stable. A session that never had recording switched on is
 * never a window: nothing records "just in case".
 */
export function recorderWindows(
  cameras: readonly { id: string; spaceIds: ReadonlySet<string> }[],
  sessions: readonly CameraSession[],
  recordingOn: ReadonlySet<string>,
  from: number,
  horizonMs = RECORDER_HORIZON_MS,
): RecorderWindow[] {
  const to = from + horizonMs;
  const out: RecorderWindow[] = [];
  for (const s of sessions) {
    if (s.status === "cancelled" || !recordingOn.has(s.id)) continue;
    const a = Date.parse(s.start);
    const b = Date.parse(s.end);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= from || a >= to) continue;
    for (const c of cameras)
      if (s.resourceIds.some((r) => c.spaceIds.has(r)))
        out.push({ cameraId: c.id, sessionId: s.id, startsAt: s.start, endsAt: s.end });
  }
  return out.sort(
    (x, y) =>
      Date.parse(x.startsAt) - Date.parse(y.startsAt) ||
      x.cameraId.localeCompare(y.cameraId) ||
      x.sessionId.localeCompare(y.sessionId),
  );
}

/** A lease ends when its session ends (plus the slack); the box stops there at the latest. */
export function leaseValidUntil(sessionEnd: string): string {
  return new Date(Date.parse(sessionEnd) + RECORDING_SLACK_MS).toISOString();
}

/** Why the server keeps a file out, for good (`discard`: the box deletes it). Words, never a name. */
export type RecordingDiscardReason =
  /** The camera was removed or its recorder unpaired. */
  | "camera_removed"
  /** No booked session of this id books the camera's space. */
  | "no_session"
  /** The session does not have recording switched on. */
  | "recording_off"
  /** The file lies outside its session (with the slack). */
  | "outside_session"
  /** No arm lease was given for this camera and session before the file started. */
  | "no_lease"
  /** Nobody is checked in at the session. */
  | "nobody_checked_in"
  /** A checked-in athlete has no current filming consent. */
  | "consent_missing"
  /** Older than the retention period: it is never accepted. */
  | "too_old"
  /** Larger than a recording file may be, or an empty file. */
  | "bad_size";

/** Why the server can't decide yet (`later`: the box keeps the file and asks again). */
export type RecordingLaterReason =
  /** The academy's Ops switch or the platform kill switch is off, or could not be read. */
  | "switched_off"
  /** Attendance or consent could not be read. */
  | "unknown";

export type RecordingUploadDecision =
  | { decision: "upload" }
  | { decision: "discard"; reason: RecordingDiscardReason }
  | { decision: "later"; reason: RecordingLaterReason };

export interface RecordingUploadInput {
  switchesOn: boolean;
  /** The camera exists, belongs to the asking recorder and was not removed. */
  cameraActive: boolean;
  /** The session the file names, if it books the camera's space; null otherwise. */
  session: CameraSession | null;
  recordingOn: boolean;
  /** When the earliest lease for this camera and session was given, or null. */
  leaseIssuedAt: string | null;
  startedAt: string;
  endedAt: string;
  sizeBytes: number;
  /** The gate evaluated now, on the server. */
  gate: RecordingGateDecision;
  now: number;
}

/**
 * The server's decision on one file. Fails closed: the switches and the reads that could fail answer `later`;
 * everything that can never become right answers `discard`. The consent gate must arm NOW, so a child without a
 * filming consent who checked in while the box was offline keeps the whole file out.
 */
export function recordingUploadDecision(i: RecordingUploadInput): RecordingUploadDecision {
  const start = Date.parse(i.startedAt);
  const end = Date.parse(i.endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
    return { decision: "discard", reason: "outside_session" };
  if (i.now - start > RECORDING_RETENTION_DAYS * 86_400_000)
    return { decision: "discard", reason: "too_old" };
  if (!Number.isInteger(i.sizeBytes) || i.sizeBytes <= 0 || i.sizeBytes > RECORDING_MAX_BYTES)
    return { decision: "discard", reason: "bad_size" };
  if (!i.switchesOn) return { decision: "later", reason: "switched_off" };
  if (!i.cameraActive) return { decision: "discard", reason: "camera_removed" };
  if (!i.session || i.session.status === "cancelled")
    return { decision: "discard", reason: "no_session" };
  if (!i.recordingOn) return { decision: "discard", reason: "recording_off" };
  const sStart = Date.parse(i.session.start);
  const sEnd = Date.parse(i.session.end);
  if (start < sStart - RECORDING_SLACK_MS || end > sEnd + RECORDING_SLACK_MS)
    return { decision: "discard", reason: "outside_session" };
  if (!i.leaseIssuedAt || Date.parse(i.leaseIssuedAt) > start + RECORDING_SLACK_MS)
    return { decision: "discard", reason: "no_lease" };
  if (i.gate.arm) return { decision: "upload" };
  switch (i.gate.hold) {
    case "consent_missing":
      return { decision: "discard", reason: "consent_missing" };
    case "nobody_checked_in":
      return { decision: "discard", reason: "nobody_checked_in" };
    case "recording_off":
      return { decision: "discard", reason: "recording_off" };
    case "no_session":
      return { decision: "discard", reason: "no_session" };
    case "switched_off":
      return { decision: "later", reason: "switched_off" };
    case "unknown":
      return { decision: "later", reason: "unknown" };
  }
}
