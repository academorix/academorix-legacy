/**
 * The coach's spoken note on a match (ACA-1430, flag `video.matchNote`): a short voice recording
 * kept with the match, for the team's coaches and the academy's staff who may open the match, and
 * nobody else. It reuses the voice-note recording of messages (same audio types, same size and
 * length bounds, same scan queue); the file is a private `match_note` slot that only the match's
 * own service signs, after its own check of who is asking. It is never sent to families, never
 * transcribed or analysed, and never named in a notification: a coach may say a child's name in
 * it, so it stays with the staff who may already read the match's video.
 *
 * The rules here are what the service checks of a stored file before it keeps it with a match.
 */
import { MAX_VOICE_NOTE_BYTES, MAX_VOICE_NOTE_SECONDS, VOICE_NOTE_TYPES } from "../documents/files";

/** The files service's purpose for the recording (private; never signed by the generic download). */
export const MATCH_NOTE_PURPOSE = "match_note";

export const MATCH_NOTE_MAX_BYTES = MAX_VOICE_NOTE_BYTES;
export const MATCH_NOTE_MIN_SECONDS = 1;
export const MATCH_NOTE_MAX_SECONDS = MAX_VOICE_NOTE_SECONDS;

/** What the service knows of a stored file when a coach attaches it to a match. */
export interface MatchNoteFile {
  purpose: string;
  mime: string;
  sizeBytes: number;
  durationSeconds: number | null;
}

/** Why this file cannot be a match's spoken note, or null when it can. */
export function matchNoteFileReason(f: MatchNoteFile): string | null {
  if (f.purpose !== MATCH_NOTE_PURPOSE) return "This file was recorded for something else";
  if (!VOICE_NOTE_TYPES[f.mime]) return "A match note is a voice recording";
  if (f.sizeBytes <= 0 || f.sizeBytes > MATCH_NOTE_MAX_BYTES)
    return "A match note can be up to 5 MB";
  if (f.durationSeconds === null || !Number.isInteger(f.durationSeconds))
    return "A match note needs its length in whole seconds";
  if (f.durationSeconds < MATCH_NOTE_MIN_SECONDS) return "A match note is at least a second long";
  if (f.durationSeconds > MATCH_NOTE_MAX_SECONDS) return "A match note can be up to 5 minutes";
  return null;
}
