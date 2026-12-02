import type {
  CamerasOverviewView,
  NextRecordedSessionView,
  RecorderCodeState,
  StreamSetupState,
  VenueCameraView,
} from "@academorix/api";

/*
 * Pure helpers for cameras that stream themselves (ACA-2830; boards VenueCameraAdd "A camera that sends its own stream"
 * and "A phone on a tripod", VenueCameras, VisionAddStream): how a camera is connected, the words the cameras list
 * shows for one with no recorder, the setup status of a new own-stream camera, a key shown masked until "Show", which
 * of the Vision home's two layouts applies, and the consent line of a recorded session. No React, no i18n calls: the
 * views turn the keys into words. Tested beside (stream-words.test.ts).
 */

/** How a camera reaches Academorix (the cameras list's connection column and its icon). */
export type CameraWay = "recorder" | "own_stream" | "phone";

export function cameraWay(connection: string): CameraWay {
  if (connection === "own_stream" || connection === "phone") return connection;
  return "recorder";
}

/** The connection column for a camera with no recorder: keys under `console.venueCameras.way.` */
export function wayWords(c: Pick<VenueCameraView, "connection">): {
  key: "ownStream" | "phone" | null;
} {
  const way = cameraWay(c.connection);
  return { key: way === "own_stream" ? "ownStream" : way === "phone" ? "phone" : null };
}

/**
 * The line under a phone camera's state when nothing is booked next: a phone does not follow the calendar, it records
 * only when a coach presses Record (board VenueCameras "Started from the phone"). Null means the usual line.
 */
export function phoneLine(
  c: Pick<VenueCameraView, "connection" | "state" | "now" | "next">,
): "fromPhone" | null {
  if (cameraWay(c.connection) !== "phone") return null;
  if (c.state === "offline" || c.state === "unreachable") return null;
  if (c.state === "recording" && c.now) return null;
  return c.next ? null : "fromPhone";
}

/** The setup status chip of a new own-stream camera (an icon and a word, never colour alone). */
export interface SetupChip {
  key: "waiting" | "picture" | "added" | "expired";
  tone: "default" | "success" | "danger";
  /** True while the dialog still waits (a spinner instead of an icon). */
  busy: boolean;
}

export function setupChip(setup: StreamSetupState | undefined): SetupChip {
  switch (setup) {
    case "picture":
      return { key: "picture", tone: "success", busy: false };
    case "added":
      return { key: "added", tone: "success", busy: false };
    case "expired":
      return { key: "expired", tone: "danger", busy: false };
    default:
      return { key: "waiting", tone: "default", busy: true };
  }
}

/** "Add the camera" lights up once the first picture arrived (a phone needs no picture: it sends one only to record). */
export function canAddStream(connection: "own_stream" | "phone", setup: StreamSetupState): boolean {
  if (setup === "added" || setup === "expired") return false;
  return connection === "phone" || setup === "picture";
}

/** A key as the dialog shows it before "Show": its first four and last four characters, dots between. */
export function maskKey(key: string): string {
  if (key.length <= 8) return "•".repeat(key.length);
  return `${key.slice(0, 4)}${"•".repeat(Math.min(20, key.length - 8))}${key.slice(-4)}`;
}

/** A pairing code that can't be used any more (run out, cancelled, or its clock reached zero). */
export function codeRanOut(state: RecorderCodeState, secondsLeft: number): boolean {
  return state === "expired" || state === "cancelled" || secondsLeft <= 0;
}

/** The phone dialog's step: the code until the phone paired, then naming it. */
export function phoneStep(state: RecorderCodeState, cameraId: string | null): "code" | "name" {
  return state === "paired" && cameraId ? "name" : "code";
}

/** The Vision home's layout (board VisionAddStream): no camera yet, or cameras running. */
export function visionLayout(
  o: Pick<CamerasOverviewView, "cameras"> | undefined,
): "empty" | "running" {
  return o && o.cameras > 0 ? "running" : "empty";
}

/**
 * The consent line of a recorded session coming up: "13 of 15 with video consent" (`counts`), or `unknown` when the
 * roster could not be read. Counts only, never a name.
 */
export function consentWords(
  s: Pick<NextRecordedSessionView, "withConsent" | "athletes">,
): { key: "counts"; withConsent: number; athletes: number } | { key: "unknown" } {
  if (s.withConsent === null || s.athletes === null) return { key: "unknown" };
  return { key: "counts", withConsent: s.withConsent, athletes: s.athletes };
}

/** The chip of a recorded session coming up: one camera offline (warning) or recording on. */
export function nextSessionChip(s: Pick<NextRecordedSessionView, "cameraOffline">): {
  key: "cameraOffline" | "recordingOn";
  tone: "warning" | "success";
} {
  return s.cameraOffline
    ? { key: "cameraOffline", tone: "warning" }
    : { key: "recordingOn", tone: "success" };
}

/** Footage used this month in whole hours and minutes ("2 h 15 min" → { hours: 2, minutes: 15 }). */
export function footage(minutes: number): { hours: number; minutes: number } {
  const m = Math.max(0, Math.floor(minutes));
  return { hours: Math.floor(m / 60), minutes: m % 60 };
}
