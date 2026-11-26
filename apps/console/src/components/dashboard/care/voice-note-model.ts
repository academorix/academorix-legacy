import { MAX_VOICE_NOTE_BYTES, MAX_VOICE_NOTE_SECONDS, VOICE_NOTE_TYPES } from "@academorix/domain";

/*
 * Voice messages recorded in the console (MSG-6): the pure parts of the recorder (which
 * container to record, and the finished recording as an upload or the reason it can't be one).
 */

/** Container types tried in order; the first the browser records is used. */
export const RECORD_TYPES = [
  "audio/webm;codecs=opus",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/webm",
] as const;

/** 64 kbit/s keeps five minutes well under the 5 MB bound. */
export const BITS_PER_SECOND = 64_000;

const EXTENSION: Readonly<Record<string, string>> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/ogg": "ogg",
  "audio/aac": "aac",
  "audio/mpeg": "mp3",
};

/** True when this browser can record audio at all. */
export function canRecordVoice(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

/** The first container type this browser records, or "" to let it choose. */
export function recordType(): string {
  for (const t of RECORD_TYPES) if (MediaRecorder.isTypeSupported(t)) return t;
  return "";
}

/** The recorded blob's base type (`audio/webm;codecs=opus` → `audio/webm`). */
export function baseAudioType(type: string): string {
  return type.split(";")[0]!.trim().toLowerCase();
}

/**
 * The finished recording as an upload, or the reason it can't be one. Whole seconds between 1
 * and the five-minute bound; only a type the files service admits as a voice note.
 */
export function voiceNoteFile(
  blob: Blob,
  elapsedMs: number,
  now = Date.now(),
):
  | { ok: true; file: File; seconds: number }
  | { ok: false; reason: "empty" | "tooLarge" | "failed" } {
  const mime = baseAudioType(blob.type || "audio/webm");
  if (!VOICE_NOTE_TYPES[mime]) return { ok: false, reason: "failed" };
  if (blob.size <= 0 || elapsedMs < 1000) return { ok: false, reason: "empty" };
  if (blob.size > MAX_VOICE_NOTE_BYTES) return { ok: false, reason: "tooLarge" };
  const seconds = Math.min(MAX_VOICE_NOTE_SECONDS, Math.max(1, Math.round(elapsedMs / 1000)));
  const file = new File([blob], `voice-${now}.${EXTENSION[mime] ?? "webm"}`, { type: mime });
  return { ok: true, file, seconds };
}
