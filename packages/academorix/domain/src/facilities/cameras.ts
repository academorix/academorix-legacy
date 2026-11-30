/**
 * Venue cameras (ACA-2830, Cameras 1; "Vision: the full plan" sections 7 and 8): the pure rules the
 * facilities service and the console share. No I/O here.
 *
 *  - A camera watches one space. It records only a booked session in that space that has recording
 *    switched on, and only while the academy's Ops switch and the platform kill switch are both on.
 *  - The consent gate is automatic and decided on the server: recording arms only when at least one
 *    athlete is checked in and every checked-in athlete has a current filming consent; it stops the
 *    moment one is withdrawn or an athlete without it checks in. Anything the server could not read
 *    (attendance, consent, the switches) holds recording: the gate fails closed.
 *  - Players without a video analysis consent may appear in a recording, but are never measured or
 *    named (the video-analysis pipeline's own consent snapshot decides that, not this rule).
 */

/** How a camera reaches Academorix: its own stream (Cameras 1, ACA-2830), the venue recorder (Cameras 3, ACA-2832) or a phone. */
export type CameraConnection = "own_stream" | "recorder" | "phone";

export const CAMERA_CONNECTIONS: readonly CameraConnection[] = ["own_stream", "recorder", "phone"];

/** A camera's name is the academy's own words ("Pitch 1 north"), 1 to 60 characters. */
export const CAMERA_NAME_MAX = 60;

/** The most cameras one academy may add (a venue rarely has more than a dozen). */
export const CAMERAS_PER_ACADEMY_MAX = 100;

/** A camera that has not confirmed setup ("Add the camera") within this many hours is removed with its live input. */
export const CAMERA_DRAFT_HOURS = 24;

/** The problem with a camera name, or null when it is fine. */
export function cameraNameProblem(name: unknown): string | null {
  if (typeof name !== "string") return "Give the camera a name";
  const t = name.trim();
  if (!t) return "Give the camera a name";
  if (t.length > CAMERA_NAME_MAX)
    return `Keep the camera name to ${CAMERA_NAME_MAX} characters or fewer`;
  return null;
}

/** What a camera is doing now, as the cameras list shows it (state icon + word, never colour alone). */
export type CameraLiveState = "recording" | "connected" | "offline" | "idle";

export interface CameraStateInput {
  /** Recording is armed on the provider for a session running now. */
  armed: boolean;
  /** The provider's last answer about the camera's connection; null when it could not be read. */
  connected: boolean | null;
  /** A session with recording switched on runs in the camera's space now. */
  inRecordedSession: boolean;
  /** When the camera was last seen disconnected after being connected (ISO 8601), if known. */
  offlineSince: string | null;
  /** When the session running now started (ISO 8601), if one runs. */
  sessionStart: string | null;
}

/**
 * The state word of a camera:
 *  - `recording`: armed and connected;
 *  - `offline`: a recorded session runs now and the camera is not connected (or the provider can't
 *    say), since the moment it dropped, else since the session started;
 *  - `connected`: connected, not recording (between sessions, or held by the consent gate);
 *  - `idle`: nothing to record now and no picture (the list then shows the next session).
 */
export function cameraLiveState(i: CameraStateInput): {
  state: CameraLiveState;
  since: string | null;
} {
  if (i.armed && i.connected === true) return { state: "recording", since: null };
  if (i.inRecordedSession && i.connected !== true)
    return { state: "offline", since: i.offlineSince ?? i.sessionStart };
  if (i.connected === true) return { state: "connected", since: null };
  return { state: "idle", since: null };
}

/** Why recording is held (never a name; counts only). */
export type RecordingHold =
  /** The academy's Ops switch or the platform kill switch is off, or could not be read. */
  | "switched_off"
  /** No session is booked in the camera's space now. */
  | "no_session"
  /** The session running now does not have recording switched on. */
  | "recording_off"
  /** Nobody is checked in yet (a register with no arrival is not a check-in). */
  | "nobody_checked_in"
  /** At least one checked-in athlete has no current filming consent. */
  | "consent_missing"
  /** Attendance or consent could not be read: hold rather than guess. */
  | "unknown";

export const RECORDING_HOLDS: readonly RecordingHold[] = [
  "switched_off",
  "no_session",
  "recording_off",
  "nobody_checked_in",
  "consent_missing",
  "unknown",
];

export interface RecordingGateInput {
  /** The academy's Ops switch AND the platform kill switch, both read on the server now. */
  switchesOn: boolean;
  /** The session booked in the camera's space now, if any. */
  sessionId: string | null;
  /** That session has recording switched on. */
  recordingOn: boolean;
  /** Athlete ids observed in at the session; null when attendance could not answer. */
  checkedIn: readonly string[] | null;
  /** Of `checkedIn`, the ids with a current filming consent; null when safety could not answer. */
  consented: readonly string[] | null;
}

export type RecordingGateDecision =
  | { arm: true; sessionId: string; checkedIn: number }
  | { arm: false; hold: RecordingHold; missing: number };

/**
 * The automatic consent gate. Fails closed: every unknown holds. `missing` is how many checked-in
 * athletes lack consent (0 for every other hold), a count the audit and the console may show.
 */
export function recordingGate(i: RecordingGateInput): RecordingGateDecision {
  if (!i.switchesOn) return { arm: false, hold: "switched_off", missing: 0 };
  if (!i.sessionId) return { arm: false, hold: "no_session", missing: 0 };
  if (!i.recordingOn) return { arm: false, hold: "recording_off", missing: 0 };
  if (i.checkedIn === null || i.consented === null)
    return { arm: false, hold: "unknown", missing: 0 };
  const inNow = new Set(i.checkedIn);
  if (inNow.size === 0) return { arm: false, hold: "nobody_checked_in", missing: 0 };
  const ok = new Set(i.consented);
  let missing = 0;
  for (const id of inNow) if (!ok.has(id)) missing++;
  if (missing > 0) return { arm: false, hold: "consent_missing", missing };
  return { arm: true, sessionId: i.sessionId, checkedIn: inNow.size };
}

/** A session as the camera rules see it: its id, its window and the spaces it books. */
export interface CameraSession {
  id: string;
  start: string;
  end: string;
  resourceIds: readonly string[];
  status: string;
}

/**
 * The session a camera watching `spaceId` belongs to at `at` (ms): one that books the space (or a
 * part of it, `withinSpace`) and runs at that moment. Cancelled sessions never count. With two at
 * once (a clash), the one that started first wins, then the lower id, so the answer is stable.
 */
export function sessionForCamera(
  sessions: readonly CameraSession[],
  spaceIds: ReadonlySet<string>,
  at: number,
): CameraSession | null {
  const running = sessions
    .filter(
      (s) =>
        s.status !== "cancelled" &&
        Date.parse(s.start) <= at &&
        at < Date.parse(s.end) &&
        s.resourceIds.some((r) => spaceIds.has(r)),
    )
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id));
  return running[0] ?? null;
}

/** The next session in the camera's space after `at` (ms), or null. */
export function nextSessionForCamera(
  sessions: readonly CameraSession[],
  spaceIds: ReadonlySet<string>,
  at: number,
): CameraSession | null {
  const ahead = sessions
    .filter(
      (s) =>
        s.status !== "cancelled" &&
        Date.parse(s.start) > at &&
        s.resourceIds.some((r) => spaceIds.has(r)),
    )
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id));
  return ahead[0] ?? null;
}

/**
 * Whole minutes of footage from recording windows ([armedAt, stoppedAt or now)) that started at or
 * after `since` (ms). A window still open counts up to `now`.
 */
export function footageMinutes(
  windows: readonly { armedAt: string; stoppedAt: string | null }[],
  since: number,
  now: number,
): number {
  let ms = 0;
  for (const w of windows) {
    const a = Date.parse(w.armedAt);
    if (!Number.isFinite(a) || a < since) continue;
    const b = w.stoppedAt ? Date.parse(w.stoppedAt) : now;
    if (Number.isFinite(b) && b > a) ms += b - a;
  }
  return Math.floor(ms / 60_000);
}
