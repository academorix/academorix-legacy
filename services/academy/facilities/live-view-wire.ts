/*
 * The coach live view's wire shapes (ACA-2833, ADR 0081). The coach's shapes carry the academy's own words (camera,
 * venue and space names, team names), times, ways and holds; never a person, a check-in or a consent answer. The
 * recorder's shapes carry ids, times and addresses only.
 */

/** venue: from the recorder over the venue's network; remote: WHEP from the streaming provider. */
export type LiveViewWayKind = "venue" | "remote";

/** Why a camera can't be watched now (a word, never a name). */
export type LiveViewHoldWord =
  | "switched_off"
  | "no_session"
  | "recording_off"
  | "camera_offline"
  | "nobody_checked_in"
  | "consent_missing"
  | "unknown"
  | "no_way";

/** One camera the caller coaches a session in front of now. */
export interface LiveViewCameraWire {
  cameraId: string;
  cameraName: string;
  venueName: string;
  spaceName: string;
  sessionId: string;
  /** The session's team (never a session title). */
  teamName: string | null;
  startsAt: string;
  endsAt: string;
  /** It can be watched now; else `hold` says why not. */
  open: boolean;
  hold: LiveViewHoldWord | null;
  /** The ways it would open with, venue first. */
  ways: LiveViewWayKind[];
}

export interface LiveViewCamerasWire {
  cameras: LiveViewCameraWire[];
  at: string;
}

/**
 * One way to play. venue: POST the WHEP offer to `url` with `Authorization: Bearer <ticket>` (one connection, before
 * `expiresAt`), on the venue's network only. remote: POST the WHEP offer to `url` (it carries the provider's token
 * and stops working at `expiresAt`). Never shared, sent by message or push, or stored by the app.
 */
export interface LiveViewWayWire {
  way: LiveViewWayKind;
  url: string;
  ticket: string | null;
  expiresAt: string;
}

/** An open live view: renew it before `renewAfterSeconds` passes; a refused renewal means it has ended. */
export interface LiveViewWire {
  viewId: string;
  cameraId: string;
  cameraName: string;
  sessionId: string;
  teamName: string | null;
  validUntil: string;
  renewAfterSeconds: number;
  ways: LiveViewWayWire[];
}

export interface LiveViewEndWire {
  viewId: string;
  ended: boolean;
}

// --- the recorder's shapes -----------------------------------------------------------------------------------------

/** The live views the recorder may serve now (it cuts any other) and the feeds it sends to the provider. */
export interface RecorderLiveWire {
  views: { viewId: string; cameraId: string; validUntil: string; venue: boolean }[];
  /** Send this camera's picture to the provider while listed: SRT or RTMPS only, never WHIP. Never logged. */
  feeds: { cameraId: string; protocol: "srt" | "rtmps"; url: string; until: string }[];
}

/** The server's answer to a coach's ticket at the recorder: serve this camera until `validUntil`, or nothing. */
export interface RecorderLiveCheckWire {
  allowed: boolean;
  cameraId: string | null;
  viewId: string | null;
  validUntil: string | null;
}
