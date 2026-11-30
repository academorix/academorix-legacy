import type { RecorderLiveWire } from "./live-view-wire";

/*
 * The venue recorder's wire shapes (ACA-2832). Staff shapes carry the academy's own words (camera, recorder and
 * space names, team names) and states; nothing about a person. The box's shapes carry ids, times and words only.
 */

/** waiting | paired | expired | cancelled */
export type RecorderCodeState = "waiting" | "paired" | "expired" | "cancelled";

export interface RecorderCodeWire {
  codeId: string;
  venueId: string;
  state: RecorderCodeState;
  expiresAt: string;
  secondsLeft: number;
  /** The recorder it paired, once paired. */
  recorderId: string | null;
}

/** A new code: the only answer that ever carries the code itself ("K7M-4Q9"), shown once. */
export interface NewRecorderCodeWire extends RecorderCodeWire {
  code: string;
  venueName: string;
}

export interface FoundCameraWire {
  id: string;
  manufacturer: string | null;
  model: string | null;
  /** Already added as one of the venue's cameras. */
  added: boolean;
  lastSeenAt: string;
}

export interface RecorderWire {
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
  /** Cameras it found on the venue's network, added or not. */
  found: FoundCameraWire[];
  version: number;
}

/** A session on a camera's line: its team's name (never a session title) and its times. */
export interface CameraSessionLineWire {
  sessionId: string;
  teamName: string | null;
  startsAt: string;
  endsAt: string;
  recordingOn: boolean;
}

export interface CameraLastRecordingWire {
  sessionId: string;
  teamName: string | null;
  startedAt: string;
  minutes: number;
  /** Less was kept than the session lasted (a camera dropped, or the gate held part of it). */
  cutShort: boolean;
}

/** recording | connected | offline | idle | unreachable */
export type VenueCameraState = "recording" | "connected" | "offline" | "idle" | "unreachable";

export interface VenueCameraWire {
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
  now: CameraSessionLineWire | null;
  next: CameraSessionLineWire | null;
  lastRecording: CameraLastRecordingWire | null;
  /**
   * How much of the pitch the camera sees (0 to 1) from its pitch marks (ACA-2831), or null when its pitch is not
   * marked. The list says "sees 78% of the pitch" for a camera that sees part of it.
   */
  pitchShare: number | null;
  version: number;
}

export interface VenueCamerasWire {
  venueId: string;
  venueName: string;
  /** The spaces under the venue a camera may watch (for "Space it watches"). */
  spaces: { id: string; name: string }[];
  cameras: VenueCameraWire[];
  recorders: RecorderWire[];
  /** The server's answer: may the caller pair, add, rename, remove and switch recording on here. */
  canManage: boolean;
  at: string;
}

export interface SessionRecordingWire {
  sessionId: string;
  recordingOn: boolean;
}

// --- the box's shapes ----------------------------------------------------------------------------------------------

export interface RecorderPairWire {
  recorderId: string;
  /** The box's credential, shown to it once; the server keeps only its SHA-256. */
  credential: string;
  venueName: string;
  pollSeconds: number;
}

export interface RecorderWindowWire {
  cameraId: string;
  sessionId: string;
  startsAt: string;
  endsAt: string;
  /** The arm lease while the gate arms the running session; record only while one is held. */
  leaseId: string | null;
  leaseValidUntil: string | null;
  /** Why it is not armed (a word, never a name): upcoming | the gate's hold. */
  hold: string | null;
}

export interface RecorderReportWire {
  serverTime: string;
  pollSeconds: number;
  venueName: string;
  /** Off: record nothing new and keep what is buffered (uploads answer later). */
  switchedOn: boolean;
  cameras: { cameraId: string; deviceKey: string; name: string }[];
  windows: RecorderWindowWire[];
  /** The coach live view (ACA-2833): views it may serve (it cuts any other) and the feeds it sends. */
  live: RecorderLiveWire;
}

export interface RecorderUploadLinksWire {
  fileId: string;
  uploadId: string;
  partSize: number;
  parts: { partNumber: number; url: string; sizeBytes: number }[];
  resumable?: { url: string; chunkBytes: number };
  expiresAt: string;
}

/** upload (with links) | stored (already done) | discard (delete it) | later (keep it, ask again) */
export interface RecorderRecordingWire {
  recordingId: string | null;
  decision: "upload" | "stored" | "discard" | "later";
  reason: string | null;
  upload: RecorderUploadLinksWire | null;
  retryAfterSeconds: number | null;
}
