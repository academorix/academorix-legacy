import type {
  PairingCodeState,
  PhoneRecordState,
  RecordingHold,
  StreamSetupState,
} from "@academorix/domain";

/*
 * Wire shapes of cameras that stream themselves (ACA-2830): what the console and a paired phone get. A key or an
 * ingest address is in `StreamKeyWire` (one person's one-time view, `cameras.manage`) and in a phone's answer while
 * it records, and nowhere else. No shape names a person or carries a consent answer.
 */

/** A camera that streams itself, as the setup dialog and the list see it (never its key). */
export interface StreamCameraWire {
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

/** The one-time view of a camera's addresses and key (`cameras.manage`; shown once, never stored by Academorix). */
export interface StreamKeyWire {
  cameraId: string;
  rtmps: { url: string; key: string } | null;
  srt: { url: string } | null;
  keyTail: string;
  shownAt: string;
}

export interface PhoneCodeWire {
  codeId: string;
  venueId: string;
  state: PairingCodeState;
  expiresAt: string;
  secondsLeft: number;
  /** The phone camera it made, once paired. */
  cameraId: string | null;
}

export interface NewPhoneCodeWire extends PhoneCodeWire {
  code: string;
  venueName: string;
}

/** A phone's pairing answer: the only one that carries its credential. */
export interface PhonePairWire {
  cameraId: string;
  credential: string;
  venueName: string;
  pollSeconds: number;
}

/** What the phone shows: its camera, the session now and the line under Record (words and counts only). */
export interface PhoneStateWire {
  cameraId: string;
  cameraName: string;
  venueName: string;
  spaceName: string | null;
  state: PhoneRecordState;
  hold: RecordingHold | null;
  session: { sessionId: string; teamName: string | null; endsAt: string } | null;
  pollSeconds: number;
  /** Only while the phone records: where it sends its picture. Never stored on the phone. */
  ingest: { rtmps: { url: string; key: string } | null; srt: { url: string } | null } | null;
}

/** A camera in the Vision home's health table. */
export interface CameraHealthWire {
  cameraId: string;
  name: string;
  venueId: string;
  venueName: string;
  spaceName: string;
  connection: string;
  recorderName: string | null;
  recorderOnline: boolean | null;
  state: "recording" | "connected" | "offline" | "idle" | "unreachable";
  since: string | null;
  now: { teamName: string | null; endsAt: string } | null;
  next: { teamName: string | null; startsAt: string } | null;
}

/** A recorded session coming up, with how many on its roster may be filmed. */
export interface NextRecordedSessionWire {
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

/** The Vision home's camera part (board VisionAddStream): figures, health, the next recorded sessions. */
export interface CamerasOverviewWire {
  /** The server's answer: may the caller add a stream (owners and admins, `cameras.manage`). */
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
  health: readonly CameraHealthWire[];
  venuesWithoutCamera: readonly { venueId: string; name: string }[];
  nextSessions: readonly NextRecordedSessionWire[];
  /** Athletes of the academy with a current video analysis consent, of all athletes (the empty state's card). */
  analysisConsent: { withConsent: number; athletes: number } | null;
  checkedAt: string;
}
