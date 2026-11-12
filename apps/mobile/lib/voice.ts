import { MAX_VOICE_NOTE_SECONDS, type FileDraft } from "@academorix/domain";
import type * as ExpoAudio from "expo-audio";
import { File } from "expo-file-system";
import { useEffect, useState } from "react";

/**
 * Voice messages (row 2.70): the `expo-audio` native module behind a lazy loader, so a build
 * that predates the module still runs. Screens never import `expo-audio` directly: they take
 * the module from `useAudio()` and render the recorder / player only when it is there.
 *
 * A recording stays on this device until it is sent (the composer uploads it through the
 * files service, which bounds its type, size and length again) and is deleted when discarded.
 */
export type AudioModule = typeof ExpoAudio;

let loading: Promise<AudioModule | null> | null = null;

/** `expo-audio`, loaded once; null when this build has no audio module. */
export function loadAudio(): Promise<AudioModule | null> {
  loading ??= import("expo-audio").then(
    (m) => m,
    () => null,
  );
  return loading;
}

/** The audio module: `undefined` while loading, `null` when this build has none. */
export function useAudio(): AudioModule | null | undefined {
  const [audio, setAudio] = useState<AudioModule | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void loadAudio().then((m) => {
      if (live) setAudio(m);
    });
    return () => {
      live = false;
    };
  }, []);
  return audio;
}

/** What the recorder writes with the high-quality preset on both platforms: AAC in an MP4 box. */
export const VOICE_NOTE_MIME = "audio/mp4";

/**
 * The file slot draft of a finished recording, or null when the file is empty or missing.
 * The byte size is read from the file itself: the files service refuses an upload whose size
 * differs from the declared one.
 */
export function voiceNoteDraft(uri: string, durationMillis: number): FileDraft | null {
  let sizeBytes = 0;
  try {
    sizeBytes = new File(uri).size ?? 0;
  } catch {
    return null;
  }
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) return null;
  const seconds = Math.min(MAX_VOICE_NOTE_SECONDS, Math.max(1, Math.round(durationMillis / 1000)));
  return {
    name: `voice-${Date.now()}.m4a`,
    mime: VOICE_NOTE_MIME,
    sizeBytes,
    url: uri,
    durationSeconds: seconds,
  };
}

/** Removes a discarded recording from the device; a missing file is fine. */
export function discardRecording(uri: string | null | undefined): void {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // already gone
  }
}
