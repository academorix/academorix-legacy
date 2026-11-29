/**
 * Cameras 1 (ACA-2830; boards VenueCameraAdd "A camera that sends its own stream" and "A phone on a tripod",
 * VisionAddStream): the pure rules for a camera that streams to Academorix itself, either a camera with its own
 * streaming settings or a coach's phone. No I/O here; the facilities service and the console share them.
 *
 *  - Each such camera has its own live input at the streaming provider (ADR 0034), fed over RTMPS or SRT only (an
 *    encrypted address). Its key is the provider's: Academorix keeps no copy, shows it once when it is made and
 *    makes a new one on request (the old one stops working at once). Only the last four characters are kept.
 *  - A new camera is a draft until "Add the camera": it is added once its first picture arrived. A draft nobody
 *    finished in CAMERA_DRAFT_HOURS is removed with its live input.
 *  - It records only a booked session in its space with recording switched on, only while the consent gate arms
 *    (`recordingGate` in ./cameras), and a phone only after a coach pressed Record for that session. When the gate
 *    holds, recording stops at once: the provider input is switched off (which ends the broadcast) and then on
 *    again a little later, without recording, so the camera can reconnect.
 */

import type { RecordingGateDecision } from "./cameras";

/** How many characters of a stream key the console may show after it was shown in full once. */
export const STREAM_KEY_TAIL = 4;

/** A phone camera's credential on the phone: `phn_` and 43 base64url characters. */
export const PHONE_CREDENTIAL_PREFIX = "phn_";

/** How often a phone asks the server whether it may record (seconds). */
export const PHONE_POLL_SECONDS = 10;

/** After a stop, the provider input stays switched off this long before it is switched on again, unrecorded. */
export const STREAM_RESUME_AFTER_MS = 30_000;

/** How the console's chooser offers the three ways (board VenueCameraAdd "How does the camera connect?"). */
export type CameraWay = "recorder" | "own_stream" | "phone";
export const CAMERA_WAYS: readonly CameraWay[] = ["recorder", "own_stream", "phone"];

/** The last characters of a key, or null when it is too short to show any without giving most of it away. */
export function keyTail(key: string): string | null {
  return key.length >= STREAM_KEY_TAIL * 3 ? key.slice(-STREAM_KEY_TAIL) : null;
}

/** A credential a phone sends, by shape only. */
export function isPhoneCredential(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.startsWith(PHONE_CREDENTIAL_PREFIX) &&
    /^[A-Za-z0-9_-]{43}$/.test(v.slice(PHONE_CREDENTIAL_PREFIX.length))
  );
}

/** The ingest protocols a camera may stream over: encrypted only (never plain RTMP, never WHIP). */
export type StreamProtocol = "rtmps" | "srt";

/**
 * A streaming address a camera may be given: `rtmps://` on port 443 (or none), or `srt://` with a passphrase.
 * No user name or password in the address. Anything else is refused before it reaches the console.
 */
export function streamAddressFits(protocol: StreamProtocol, url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.username || u.password || !u.hostname) return false;
  if (protocol === "rtmps") return u.protocol === "rtmps:" && (u.port === "" || u.port === "443");
  return u.protocol === "srt:" && !!u.searchParams.get("passphrase") && !!u.port;
}

/** A draft camera's end: the moment it is removed if nobody pressed "Add the camera". */
export function streamDraftUntil(now: number, hours: number): Date {
  return new Date(now + hours * 3_600_000);
}

/** Where a camera that streams itself stands in its setup (board: "Waiting for the first picture"). */
export type StreamSetupState = "waiting" | "picture" | "added" | "expired";

export function streamSetupState(
  i: { draftUntil: string | null; firstPictureAt: string | null },
  now: number,
): StreamSetupState {
  if (i.draftUntil === null) return "added";
  if (Date.parse(i.draftUntil) <= now) return "expired";
  return i.firstPictureAt ? "picture" : "waiting";
}

/** The provider input as the gate last left it. */
export interface StreamArmFacts {
  /** The session the input records now (recording on at the provider), or null. */
  armedEventId: string | null;
  /** When the input was last switched off to end a broadcast (ISO 8601), or null while it is on. */
  disabledAt: string | null;
  /**
   * An arm the provider may have taken while its answer failed (a timeout, a 5xx, a dropped connection) and whose undo
   * failed too: the rows say nothing is armed, but the provider may be recording. A stop is owed before anything else.
   */
  stopOwed: boolean;
}

/**
 * What the gate does to a camera's provider input now:
 *  - `arm`: record the session (`eventId`): the gate arms and the input does not record it yet;
 *  - `stop`: end the broadcast and stop recording: the gate holds (or arms another session) and it records;
 *  - `resume`: switch an input that was switched off on again, unrecorded, once STREAM_RESUME_AFTER_MS passed;
 *  - `keep`: nothing to change.
 * A phone records only for the session a coach pressed Record for (`requestedEventId`). An owed stop (`stopOwed`) is
 * sent first, whatever the gate decides: the next step arms again on fresh reads if it still may.
 */
export type StreamArmAction =
  | { do: "arm"; eventId: string }
  | { do: "stop" }
  | { do: "resume" }
  | { do: "keep" };

export function streamArmAction(
  facts: StreamArmFacts,
  decision: RecordingGateDecision,
  now: number,
  phone: { requestedEventId: string | null } | null,
): StreamArmAction {
  if (facts.stopOwed) return { do: "stop" };
  const wanted =
    decision.arm && (phone === null || phone.requestedEventId === decision.sessionId)
      ? decision.sessionId
      : null;
  if (facts.armedEventId !== null) {
    if (facts.armedEventId === wanted) return { do: "keep" };
    return { do: "stop" };
  }
  if (wanted !== null) return { do: "arm", eventId: wanted };
  if (facts.disabledAt !== null && now - Date.parse(facts.disabledAt) >= STREAM_RESUME_AFTER_MS)
    return { do: "resume" };
  return { do: "keep" };
}

/** What a phone shows under its Record button (a word, never a name; counts only). */
export type PhoneRecordState =
  /** Not added yet in the console (no name or space). */
  | "not_added"
  /** No session with recording on in its space now. */
  | "no_session"
  /** A session runs; the coach has not pressed Record. */
  | "ready"
  /** Record was pressed; the consent gate holds (a hold word says why). */
  | "held"
  /** Recording. */
  | "recording";

export function phoneRecordState(i: {
  added: boolean;
  sessionId: string | null;
  recordingOn: boolean;
  requestedEventId: string | null;
  armedEventId: string | null;
}): PhoneRecordState {
  if (!i.added) return "not_added";
  if (!i.sessionId || !i.recordingOn) return "no_session";
  if (i.armedEventId === i.sessionId) return "recording";
  if (i.requestedEventId === i.sessionId) return "held";
  return "ready";
}

/** The first moment of the month `at` falls in, in UTC (footage hours reset on the first of the month). */
export function monthStart(at: number): number {
  const d = new Date(at);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

/** The first moment of the next month after `at`, in UTC (the date footage hours reset). */
export function nextMonthStart(at: number): number {
  const d = new Date(at);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
}

/** Of the athletes on a session's roster, how many may be filmed: the "13 of 15 with video consent" line. */
export function consentLine(rosterIds: readonly string[], allowed: readonly string[]) {
  const roster = new Set(rosterIds);
  const ok = new Set(allowed.filter((id) => roster.has(id)));
  return { withConsent: ok.size, athletes: roster.size };
}
