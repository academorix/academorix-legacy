import assert from "node:assert/strict";
import { test } from "node:test";
import { insertMention, mentionAt, mentionHits, onDeviceSpeech } from "./composer-model.ts";

test("mentionAt finds an @ at the start or after a space", () => {
  assert.deepEqual(mentionAt("@om", 3), { start: 0, query: "om" });
  assert.deepEqual(mentionAt("how is @Omar H", 14), { start: 7, query: "Omar H" });
  assert.equal(mentionAt("mail a@b.com", 12), null);
  assert.equal(mentionAt("@a b c", 6), null);
  assert.equal(mentionAt("no mention", 5), null);
});

test("insertMention replaces the typed query", () => {
  const m = mentionAt("how is @om today", 11)!;
  assert.deepEqual(insertMention("how is @om today", m, 11, "Omar Hassan"), {
    text: "how is @Omar Hassan today",
    caret: 20,
  });
});

test("mentionHits keeps athletes, teams and sessions only", () => {
  const hits = [{ kind: "invoice" }, { kind: "team" }, { kind: "guardian" }, { kind: "athlete" }];
  assert.deepEqual(
    mentionHits(hits).map((h) => h.kind),
    ["team", "athlete"],
  );
});

test("onDeviceSpeech needs processLocally", () => {
  assert.equal(onDeviceSpeech({}), false);
  assert.equal(onDeviceSpeech({ webkitSpeechRecognition: function () {} }), false);
  class Local {
    processLocally = false;
  }
  assert.equal(onDeviceSpeech({ SpeechRecognition: Local }), false);
  assert.equal(
    onDeviceSpeech({
      SpeechRecognition: Object.assign(function () {}, { prototype: { processLocally: true } }),
    }),
    true,
  );
});
