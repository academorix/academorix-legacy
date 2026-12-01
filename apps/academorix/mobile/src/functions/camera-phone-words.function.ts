import type { PhoneRecordState, PhoneStateView, RecordingHoldWord } from "@academorix/api";

/*
 * The phone camera's pure choices (ACA-2830; Record screen): the chip a state shows (an icon and a word, never colour
 * alone), the line under Record (a hold word, never a name), which button shows, when the phone sends its picture,
 * where it sends it, how often it asks the server again, and the pairing code a person types. No React Native
 * imports: tested in node (`camera-phone-words.test.ts`).
 */

/** Where to send the picture: RTMPS (address and key) first, else SRT (its address carries its own passphrase). */
export type PublishTarget =
  | { protocol: "rtmps"; url: string; key: string }
  | { protocol: "srt"; url: string };

/** The target for an ingest answer: RTMPS when the provider gave one, else SRT, else null. */
export function publishTarget(ingest: PhoneStateView["ingest"]): PublishTarget | null {
  if (!ingest) return null;
  if (ingest.rtmps) return { protocol: "rtmps", url: ingest.rtmps.url, key: ingest.rtmps.key };
  if (ingest.srt) return { protocol: "srt", url: ingest.srt.url };
  return null;
}

export type PhoneTone = "neutral" | "accent" | "success" | "warning" | "danger";

/** The state chip: tone plus the catalogue key under `mobile.camera.state.` */
export function phoneChip(state: PhoneRecordState): { key: PhoneRecordState; tone: PhoneTone } {
  switch (state) {
    case "recording":
      return { key: state, tone: "success" };
    case "held":
      return { key: state, tone: "warning" };
    case "ready":
      return { key: state, tone: "accent" };
    default:
      return { key: state, tone: "neutral" };
  }
}

/** The line under Record: why the gate holds (`mobile.camera.hold.`), or null when nothing holds. */
export function holdLine(s: Pick<PhoneStateView, "state" | "hold">): RecordingHoldWord | null {
  if (s.state !== "held" && s.state !== "no_session") return null;
  return s.hold;
}

/** Which button the screen shows: Record while a session runs and nobody pressed it, Stop once pressed. */
export function recordAction(state: PhoneRecordState): "record" | "stop" | null {
  if (state === "ready") return "record";
  if (state === "held" || state === "recording") return "stop";
  return null;
}

/** Send the picture only while the server says it records and gave an address, on a build that can. */
export function shouldPublish(
  s: Pick<PhoneStateView, "state" | "ingest">,
  ready: boolean,
): boolean {
  return ready && s.state === "recording" && publishTarget(s.ingest) !== null;
}

/** How long to wait before asking the server again: what it asked for, between 2 and 60 seconds. */
export function pollMs(pollSeconds: number | undefined): number {
  const s = Number.isFinite(pollSeconds) ? (pollSeconds ?? 10) : 10;
  return Math.round(Math.min(60, Math.max(2, s)) * 1000);
}

/** A typed pairing code, as the server reads it: letters and digits only, upper case ("h3t 8r5" → "H3T8R5"). */
export function cleanCode(typed: string): string {
  return typed
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
}

/** A code is complete at six characters. */
export const codeComplete = (typed: string): boolean => cleanCode(typed).length === 6;
