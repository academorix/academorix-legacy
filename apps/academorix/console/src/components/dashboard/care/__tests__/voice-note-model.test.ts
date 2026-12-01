import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { baseAudioType, voiceNoteFile } from "../voice-note-model";

describe("voice notes recorded in the console (MSG-6)", () => {
  it("drops the codec parameter from the recorded type", () => {
    assert.equal(baseAudioType("audio/webm;codecs=opus"), "audio/webm");
    assert.equal(baseAudioType("Audio/MP4"), "audio/mp4");
  });

  it("names the file and rounds the length to whole seconds", () => {
    const r = voiceNoteFile(new Blob(["abc"], { type: "audio/webm;codecs=opus" }), 7400, 1);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.seconds, 7);
    assert.equal(r.file.name, "voice-1.webm");
    assert.equal(r.file.type, "audio/webm");
  });

  it("caps the length at five minutes", () => {
    const r = voiceNoteFile(new Blob(["abc"], { type: "audio/mp4" }), 301_400);
    assert.ok(r.ok && r.seconds === 300);
  });

  it("refuses an empty, too short, too large or unknown recording", () => {
    assert.deepEqual(voiceNoteFile(new Blob([], { type: "audio/webm" }), 5000), {
      ok: false,
      reason: "empty",
    });
    assert.deepEqual(voiceNoteFile(new Blob(["a"], { type: "audio/webm" }), 400), {
      ok: false,
      reason: "empty",
    });
    const big = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: "audio/webm" });
    assert.deepEqual(voiceNoteFile(big, 5000), { ok: false, reason: "tooLarge" });
    assert.deepEqual(voiceNoteFile(new Blob(["a"], { type: "video/mp4" }), 5000), {
      ok: false,
      reason: "failed",
    });
  });
});
