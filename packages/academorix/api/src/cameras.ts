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
 */

import type { Idempotent } from "./idempotency";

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
}
