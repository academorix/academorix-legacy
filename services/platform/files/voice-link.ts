import { isVoiceNote, MAX_VOICE_NOTE_SECONDS } from "@academorix/domain";

/** Every signed download (`downloadUrl`, `ownedFileUrl`, `ownedFileUrls`): five minutes. */
export const DOWNLOAD_TTL_S = 5 * 60;

/** Time on top of a voice note's length for the player to start, buffer and ride out a pause. */
export const VOICE_LINK_SLACK_S = 60;

/**
 * How long a signed download link lives (backlog FU 47, ACA-765). A signed bucket URL is a bearer
 * link: whoever holds a copy can fetch the object until it expires, without a session. A message's
 * voice note is signed per Play for a thread member and kept only for that playback, so its link
 * lives as long as one playback needs (the note's length plus `VOICE_LINK_SLACK_S`), never longer
 * than any other download. A 15-second note's link is good for 75 s instead of five minutes.
 *
 * The length is the one the files service checked at upload (1 to 300 whole seconds). An uploader
 * who states a longer length than the recording gets at most the five minutes every file already
 * had; a note with no usable length keeps the five minutes too.
 */
export function downloadTtlSeconds(f: {
  purpose: string;
  mime: string;
  durationSeconds?: number | null;
}): number {
  if (f.purpose !== "message" || !isVoiceNote(f)) return DOWNLOAD_TTL_S;
  const d = f.durationSeconds;
  if (d == null || !Number.isFinite(d) || d < 1) return DOWNLOAD_TTL_S;
  const length = Math.min(Math.ceil(d), MAX_VOICE_NOTE_SECONDS);
  return Math.min(DOWNLOAD_TTL_S, length + VOICE_LINK_SLACK_S);
}
