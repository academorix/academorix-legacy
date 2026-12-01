/**
 * Venue cameras and the venue recorder (ACA-2832, Cameras 3; boards VenueCameras and VenueCameraAdd "Pair a
 * recorder"): the API contract the console's Cameras page uses. Served by `services/academy/facilities`
 * (`recorder-staff.ts`) behind `venue.cameras.available` + `venue.cameras` (both off everywhere): while either is off
 * every call answers `not_found`.
 *
 * `cameras.view` reads a venue's cameras and recorders; `cameras.manage` (owners and admins) makes a pairing code,
 * adds, renames and removes cameras, unpairs a recorder and switches recording on for a session. `canManage` is the
 * server's answer: screens hide what it says no to. A pairing code is in `createRecorderCode`'s answer only (shown
 * once, works for 10 minutes and once, for that venue only). Nothing here names a person: states, counts, the
 * academy's own words (camera, recorder, space names) and team names.
 *
 * The box's own calls (pair, report, uploads, the live view ticket check) are not part of this contract: only the
 * recorder makes them.
 *
 * The coach live view (ACA-2833, ADR 0081), behind `venue.cameras.liveView` too: `cameras.live.view` is restricted and
 * held by coaches on their own teams only (never families, never public, never in a support session). A camera opens
 * only while its session is armed by the consent gate, as a two-minute view the app renews every
 * `renewAfterSeconds`; a refused renewal (`facilities_live_view_held`) means the view has ended. The ways to play come
 * venue first: a WHEP address on the venue's network with a one-time ticket (`Authorization: Bearer <ticket>`), then
 * a provider WHEP address. Never store, share or send a way's address or ticket.
 *
 * Cameras that stream themselves (ACA-2830, Cameras 1; board VenueCameraAdd "A camera that sends its own stream" and "A
 * phone on a tripod", and Vision's "Add a stream", board VisionAddStream). `cameras.manage` starts an own-stream camera
 * (a draft with its own live input at the streaming provider), sees its addresses and key ONCE (`showStreamKey`: the
 * answer is the only place they appear; never cache, log or store it; `replace: true` is "Make a new key"), and adds it
 * once its first picture arrived. A phone pairs with a one-time code from `createPhoneCode` (shown once, 10 minutes,
 * that venue only); the console then names it with `addStreamCamera`. The phone's own calls (`pairPhone`, `phoneState`,
 * `phoneRecord`) carry no session: the code once, then the phone's credential (`X-Camera-Credential`), kept in the
 * device's secure store and nowhere else. A phone records only the session a coach pressed Record for, and only while
 * the consent gate arms it; the ingest address in `phoneState` is there only while it records. `camerasOverview` is the
 * Vision home's camera part; `canAdd` is the server's answer to "may this person add a stream".
 */

import type { Idempotent } from "../idempotency";

/** waiting | paired | expired | cancelled */
export type RecorderCodeState = "waiting" | "paired" | "expired" | "cancelled";

export interface RecorderCodeView {
  codeId: string;
  venueId: string;
  state: RecorderCodeState;
  expiresAt: string;
  secondsLeft: number;
  /** The recorder it paired, once paired. */
  recorderId: string | null;
}

/** A new code: the only answer that carries the code itself ("K7M-4Q9"). */
export interface NewRecorderCodeView extends RecorderCodeView {
  code: string;
  venueName: string;
}

export interface FoundCameraView {
  id: string;
  manufacturer: string | null;
  model: string | null;
  added: boolean;
  lastSeenAt: string;
}

export interface RecorderView {
  id: string;
  name: string;
  venueId: string;
  online: boolean;
  lastSeenAt: string | null;
  pairedAt: string;
  softwareVersion: string | null;
  bufferUsedBytes: number;
  bufferCapBytes: number;
  pendingUploads: number;
  lostFiles: number;
  found: readonly FoundCameraView[];
  version: number;
}

/** A session on a camera's line: its team's name (never a session title) and its times. */
export interface CameraSessionLineView {
  sessionId: string;
  teamName: string | null;
  startsAt: string;
  endsAt: string;
  recordingOn: boolean;
}

export interface CameraLastRecordingView {
  sessionId: string;
  teamName: string | null;
  startedAt: string;
  minutes: number;
  cutShort: boolean;
}

/** recording | connected | offline | idle | unreachable (always shown with an icon and a word) */
export type VenueCameraState = "recording" | "connected" | "offline" | "idle" | "unreachable";

export interface VenueCameraView {
  id: string;
  name: string;
  venueId: string;
  spaceId: string;
  spaceName: string;
  /** recorder (Cameras 3); own_stream and phone are Cameras 1's */
  connection: string;
  recorderId: string | null;
  recorderName: string | null;
  state: VenueCameraState;
  since: string | null;
  now: CameraSessionLineView | null;
  next: CameraSessionLineView | null;
  lastRecording: CameraLastRecordingView | null;
  /**
   * How much of the pitch the camera sees (0 to 1) from its pitch marks (ACA-2831), or null when its pitch is not
   * marked; the list words it only when the camera sees part of the pitch.
   */
  pitchShare: number | null;
  version: number;
}

export interface VenueCamerasView {
  venueId: string;
  venueName: string;
  spaces: readonly { id: string; name: string }[];
  cameras: readonly VenueCameraView[];
  recorders: readonly RecorderView[];
  canManage: boolean;
  at: string;
}

export interface AddRecorderCamera {
  /** A camera the recorder found (`RecorderView.found[].id`). */
  foundId: string;
  name: string;
  spaceId: string;
}

/** venue: from the recorder over the venue's network; remote: WHEP from the streaming provider. */
export type LiveViewWayKind = "venue" | "remote";

/** Why a camera can't be watched now (a word, never a name; always shown with a word, never colour alone). */
export type LiveViewHoldWord =
  | "switched_off"
  | "no_session"
  | "recording_off"
  | "camera_offline"
  | "nobody_checked_in"
  | "consent_missing"
  | "unknown"
  | "no_way";

/** A camera in front of one of the caller's own sessions now. */
export interface LiveViewCameraView {
  cameraId: string;
  cameraName: string;
  venueName: string;
  spaceName: string;
  sessionId: string;
  teamName: string | null;
  startsAt: string;
  endsAt: string;
  open: boolean;
  hold: LiveViewHoldWord | null;
  ways: readonly LiveViewWayKind[];
}

export interface LiveViewCamerasView {
  cameras: readonly LiveViewCameraView[];
  at: string;
}

/** One way to play (venue: send `ticket` as a Bearer token, once, before `expiresAt`). */
export interface LiveViewWayView {
  way: LiveViewWayKind;
  url: string;
  ticket: string | null;
  expiresAt: string;
}

/** An open live view: renew it every `renewAfterSeconds`; end it when the player closes. */
export interface LiveViewView {
  viewId: string;
  cameraId: string;
  cameraName: string;
  sessionId: string;
  teamName: string | null;
  validUntil: string;
  renewAfterSeconds: number;
  ways: readonly LiveViewWayView[];
}

/** waiting (no picture yet) | picture (the first picture arrived: it can be added) | added | expired (a day passed) */
export type StreamSetupState = "waiting" | "picture" | "added" | "expired";

/** A camera that streams itself (an own-stream camera or a phone), as the setup dialog sees it. Never its key. */
export interface StreamCameraView {
  id: string;
  name: string;
  venueId: string;
  /** Null only for a phone not named yet. */
  spaceId: string | null;
  connection: "own_stream" | "phone";
  setup: StreamSetupState;
  draftUntil: string | null;
  /** The provider's last answer; null when it could not say. */
  connected: boolean | null;
  firstPictureAt: string | null;
  /** The key's last four characters, once it was shown. */
  keyTail: string | null;
  keyShownAt: string | null;
  version: number;
}

/** The one-time view of a camera's addresses and key: shown once, never cached, stored, logged or sent anywhere. */
export interface StreamKeyView {
  cameraId: string;
  rtmps: { url: string; key: string } | null;
  srt: { url: string } | null;
  keyTail: string;
  shownAt: string;
}

/** Where a phone code stands; never the code itself. */
export interface PhoneCodeView {
  codeId: string;
  venueId: string;
  state: RecorderCodeState;
  expiresAt: string;
  secondsLeft: number;
  /** The phone camera it made, once paired. */
  cameraId: string | null;
}

/** A new phone code: the only answer that carries the code itself ("H3T-8R5"). */
export interface NewPhoneCodeView extends PhoneCodeView {
  code: string;
  venueName: string;
}

/** A phone's pairing answer: the only one that carries its credential (keep it in the secure store only). */
export interface PhonePairView {
  cameraId: string;
  credential: string;
  venueName: string;
  pollSeconds: number;
}

/** not_added | no_session | ready | held | recording (always shown with an icon and a word) */
export type PhoneRecordState = "not_added" | "no_session" | "ready" | "held" | "recording";

/** Why recording is held (a word, never a name). */
export type RecordingHoldWord =
  | "switched_off"
  | "no_session"
  | "recording_off"
  | "nobody_checked_in"
  | "consent_missing"
  | "unknown";

/** What the phone shows: its camera, the session now and the line under Record (words and counts only). */
export interface PhoneStateView {
  cameraId: string;
  cameraName: string;
  venueName: string;
  spaceName: string | null;
  state: PhoneRecordState;
  hold: RecordingHoldWord | null;
  session: { sessionId: string; teamName: string | null; endsAt: string } | null;
  pollSeconds: number;
  /** Only while the phone records: where it sends its picture. Never stored, logged or shown. */
  ingest: { rtmps: { url: string; key: string } | null; srt: { url: string } | null } | null;
}

/** A camera in the Vision home's health table. */
export interface CameraHealthView {
  cameraId: string;
  name: string;
  venueId: string;
  venueName: string;
  spaceName: string;
  connection: string;
  recorderName: string | null;
  recorderOnline: boolean | null;
  state: VenueCameraState;
  since: string | null;
  now: { teamName: string | null; endsAt: string } | null;
  next: { teamName: string | null; startsAt: string } | null;
}

/** A recorded session coming up, with how many on its roster may be filmed (counts only). */
export interface NextRecordedSessionView {
  sessionId: string;
  teamName: string | null;
  startsAt: string;
  spaceName: string;
  cameras: readonly { name: string; connection: string }[];
  withConsent: number | null;
  athletes: number | null;
  /** A camera that would record it is offline now. */
  cameraOffline: boolean;
}

/** The Vision home's camera part (board VisionAddStream). */
export interface CamerasOverviewView {
  /** The server's answer: may the caller add a stream (owners and admins). */
  canAdd: boolean;
  /** Whether a camera that streams itself or a phone can be added here (a streaming provider exists). */
  streamsAvailable: boolean;
  cameras: number;
  recordingNow: number;
  nextRecording: { startsAt: string; teamName: string | null; spaceName: string } | null;
  footageMinutesThisMonth: number;
  resetsAt: string;
  offline: readonly {
    cameraId: string;
    name: string;
    since: string | null;
    teamName: string | null;
    /** Other cameras recording the same session now. */
    stillRecording: readonly string[];
  }[];
  health: readonly CameraHealthView[];
  venuesWithoutCamera: readonly { venueId: string; name: string }[];
  nextSessions: readonly NextRecordedSessionView[];
  /** Athletes with a current video analysis consent, of all athletes (the empty state's card). */
  analysisConsent: { withConsent: number; athletes: number } | null;
  checkedAt: string;
}

/** A new own-stream camera waits for its first picture: the dialog polls it while this holds. */
export const streamCameraWaiting = (c: StreamCameraView | undefined): boolean =>
  c?.setup === "waiting";

/** Still waiting for the phone: the phone dialog polls the code while this holds. */
export const phoneCodeWaiting = (c: PhoneCodeView | undefined): boolean => c?.state === "waiting";

/** Still waiting for the recorder: the Pair dialog polls the code while this holds. */
export const recorderCodeWaiting = (c: RecorderCodeView | undefined): boolean =>
  c?.state === "waiting";

export interface CamerasApi {
  /** Make a pairing code for one venue (a newer one cancels the last). */
  createRecorderCode(input: Idempotent & { venueId: string }): Promise<NewRecorderCodeView>;
  /** Where a pairing code stands; never the code itself. */
  recorderCode(codeId: string): Promise<RecorderCodeView>;
  /** Cancel a waiting code. */
  cancelRecorderCode(input: Idempotent & { codeId: string }): Promise<RecorderCodeView>;
  /** A venue's cameras, their state and sessions, and its recorders with what they found. */
  venueCameras(venueId: string): Promise<VenueCamerasView>;
  /** Add cameras a recorder found, each named and watching a space of its venue. */
  addRecorderCameras(
    input: Idempotent & { recorderId: string; cameras: readonly AddRecorderCamera[] },
  ): Promise<{ cameras: readonly { id: string; name: string; spaceId: string }[] }>;
  /** Rename a camera or change the space it watches; `version` is the one the person saw. */
  updateVenueCamera(
    input: Idempotent & { cameraId: string; version: number; name: string; spaceId: string },
  ): Promise<{ id: string; name: string; spaceId: string; version: number }>;
  /** Remove a camera. */
  removeVenueCamera(
    input: Idempotent & { cameraId: string; version: number },
  ): Promise<{ removed: boolean }>;
  /** Unpair a recorder: its credential goes at once and its cameras are removed. */
  unpairRecorder(
    input: Idempotent & { recorderId: string; version: number },
  ): Promise<{ unpaired: boolean }>;
  /** Switch recording on or off for a session (recording still needs the consent gate). */
  setSessionRecording(
    input: Idempotent & { eventId: string; on: boolean },
  ): Promise<{ sessionId: string; recordingOn: boolean }>;
  /** The cameras in front of the caller's own sessions now, each open or held with a reason (coaches only). */
  liveViewCameras(): Promise<LiveViewCamerasView>;
  /** Open a live view of one camera (coaches of the session's team, while it is armed). */
  openLiveView(input: Idempotent & { cameraId: string }): Promise<LiveViewView>;
  /** Renew an open live view for two more minutes; refused once a hold has ended it. */
  renewLiveView(input: Idempotent & { viewId: string }): Promise<LiveViewView>;
  /** End a live view (the player closed). */
  endLiveView(input: Idempotent & { viewId: string }): Promise<{ viewId: string; ended: boolean }>;
  /** Start a camera that sends its own stream: a draft with its own live input (never its key). */
  createStreamCamera(
    input: Idempotent & { venueId: string; name: string; spaceId: string },
  ): Promise<StreamCameraView>;
  /** Where an own-stream or phone camera stands in its setup (the dialog polls it while it waits). */
  streamCamera(cameraId: string): Promise<StreamCameraView>;
  /** Show the addresses and key once; `replace: true` makes a new key and switches the old one off. */
  showStreamKey(input: Idempotent & { cameraId: string; replace: boolean }): Promise<StreamKeyView>;
  /** "Add the camera": name it and say which space it watches (an own-stream camera once its picture arrived). */
  addStreamCamera(
    input: Idempotent & { cameraId: string; version: number; name: string; spaceId: string },
  ): Promise<StreamCameraView>;
  /** Make a one-time phone code for one venue (a newer one cancels the last). */
  createPhoneCode(input: Idempotent & { venueId: string }): Promise<NewPhoneCodeView>;
  /** Where a phone code stands; never the code itself. */
  phoneCode(codeId: string): Promise<PhoneCodeView>;
  /** Cancel a waiting phone code. */
  cancelPhoneCode(input: Idempotent & { codeId: string }): Promise<PhoneCodeView>;
  /** The Vision home's camera part: figures, health, the next recorded sessions. */
  camerasOverview(): Promise<CamerasOverviewView>;
  /** The phone: pair with a one-time code (no session). The answer's credential goes to the secure store only. */
  pairPhone(input: { code: string; name?: string }): Promise<PhonePairView>;
  /** The phone: its camera, the session now and the line under Record (credential only, no session). */
  phoneState(input: { credential: string }): Promise<PhoneStateView>;
  /** The phone: Record (`on: true`) or Stop for the session running now; the consent gate decides at once. */
  phoneRecord(input: { credential: string; on: boolean }): Promise<PhoneStateView>;
}
