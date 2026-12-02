import { describe, expect, it } from "vitest";

import { MAX_VOICE_NOTE_BYTES, MAX_VOICE_NOTE_SECONDS } from "../../documents/files";
import {
  MATCH_NOTE_MAX_BYTES,
  MATCH_NOTE_MAX_SECONDS,
  MATCH_NOTE_PURPOSE,
  matchNoteFileReason,
  type MatchNoteFile,
} from "../match-note";

/*
 * The coach's spoken note on a match (ACA-1430): the rules a stored file passes before it is kept
 * with a match. The same audio types, size and length bounds as a message's voice note.
 */

const file = (over: Partial<MatchNoteFile> = {}): MatchNoteFile => ({
  purpose: MATCH_NOTE_PURPOSE,
  mime: "audio/mp4",
  sizeBytes: 400_000,
  durationSeconds: 42,
  ...over,
});

describe("matchNoteFileReason", () => {
  it("shares the voice note bounds of messages", () => {
    expect(MATCH_NOTE_MAX_BYTES).toBe(MAX_VOICE_NOTE_BYTES);
    expect(MATCH_NOTE_MAX_SECONDS).toBe(MAX_VOICE_NOTE_SECONDS);
  });

  it("accepts a short voice recording made for a match note", () => {
    expect(matchNoteFileReason(file())).toBeNull();
    expect(matchNoteFileReason(file({ mime: "audio/webm", durationSeconds: 300 }))).toBeNull();
    expect(matchNoteFileReason(file({ durationSeconds: 1 }))).toBeNull();
  });

  it("refuses a file recorded for something else (a message attachment, a document)", () => {
    expect(matchNoteFileReason(file({ purpose: "message" }))).toMatch(/something else/);
    expect(matchNoteFileReason(file({ purpose: "document" }))).toMatch(/something else/);
  });

  it("refuses anything that is not a voice recording", () => {
    expect(matchNoteFileReason(file({ mime: "application/pdf" }))).toMatch(/voice recording/);
    expect(matchNoteFileReason(file({ mime: "video/mp4" }))).toMatch(/voice recording/);
  });

  it("refuses an empty or too large recording", () => {
    expect(matchNoteFileReason(file({ sizeBytes: 0 }))).toMatch(/5 MB/);
    expect(matchNoteFileReason(file({ sizeBytes: MATCH_NOTE_MAX_BYTES + 1 }))).toMatch(/5 MB/);
    expect(matchNoteFileReason(file({ sizeBytes: MATCH_NOTE_MAX_BYTES }))).toBeNull();
  });

  it("needs a length in whole seconds, from one second to five minutes", () => {
    expect(matchNoteFileReason(file({ durationSeconds: null }))).toMatch(/length/);
    expect(matchNoteFileReason(file({ durationSeconds: 12.5 }))).toMatch(/whole seconds/);
    expect(matchNoteFileReason(file({ durationSeconds: 0 }))).toMatch(/second long/);
    expect(matchNoteFileReason(file({ durationSeconds: MATCH_NOTE_MAX_SECONDS + 1 }))).toMatch(
      /5 minutes/,
    );
  });
});
