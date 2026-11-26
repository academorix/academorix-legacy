import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dictationProblem,
  insertMention,
  mentionAt,
  mentionHits,
  onDeviceSpeech,
  onDeviceSpeechPacks,
  speechLang,
  speechOptions,
  speechPlan,
} from "./composer-model.ts";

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

test("mentionHits keeps teams and sessions only, never an athlete", () => {
  const hits = [{ kind: "invoice" }, { kind: "team" }, { kind: "guardian" }, { kind: "athlete" }];
  assert.deepEqual(
    mentionHits(hits).map((h) => h.kind),
    ["team"],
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

test("onDeviceSpeechPacks finds available() and install(), null on an older browser", async () => {
  assert.equal(onDeviceSpeechPacks({}), null);
  // Older Chrome: on-device recognition but no language-pack check keeps today's path.
  assert.equal(onDeviceSpeechPacks({ SpeechRecognition: function () {} }), null);
  const seen: [string, unknown, unknown][] = [];
  const Rec = Object.assign(function () {}, {
    available(o: unknown) {
      seen.push(["available", o, this]);
      return Promise.resolve("downloadable");
    },
    install(o: unknown) {
      seen.push(["install", o, this]);
      return Promise.resolve(true);
    },
  });
  const packs = onDeviceSpeechPacks({ webkitSpeechRecognition: Rec });
  assert.ok(packs?.install);
  assert.equal(await packs.available(speechOptions("ar")), "downloadable");
  assert.equal(await packs.install(speechOptions("ar")), true);
  // Called on the constructor, with the one language, on the device only.
  assert.deepEqual(
    seen.map(([name, o]) => [name, o]),
    [
      ["available", { langs: ["ar"], processLocally: true }],
      ["install", { langs: ["ar"], processLocally: true }],
    ],
  );
  assert.ok(seen.every(([, , self]) => self === Rec));
  const checkOnly = onDeviceSpeechPacks({
    SpeechRecognition: Object.assign(function () {}, { available: () => Promise.resolve("x") }),
  });
  assert.ok(checkOnly);
  assert.equal(checkOnly.install, undefined);
});

test("speechPlan starts, installs from the press, or hides", () => {
  assert.equal(speechPlan("available", true), "start");
  assert.equal(speechPlan("downloadable", true), "install");
  assert.equal(speechPlan("downloading", true), "install");
  assert.equal(speechPlan("unavailable", true), "hide");
  assert.equal(speechPlan("unavailable", false), "hide");
  // No install(): start as today (the error then says why).
  assert.equal(speechPlan("downloadable", false), "start");
  // An answer this code doesn't know (or a failed check) keeps today's path.
  assert.equal(speechPlan(undefined, true), "start");
  assert.equal(speechPlan("maybe", true), "start");
});

test("dictationProblem maps the recognition error codes", () => {
  assert.equal(dictationProblem("not-allowed"), "blocked");
  assert.equal(dictationProblem("service-not-allowed"), "blocked");
  assert.equal(dictationProblem("language-not-supported"), "language");
  assert.equal(dictationProblem("no-speech"), "noSpeech");
  // The person (or the page) stopped it: no toast.
  assert.equal(dictationProblem("aborted"), null);
  for (const code of ["network", "audio-capture", "bad-grammar", undefined, 3])
    assert.equal(dictationProblem(code), "failed");
});

test("speechLang asks for a regional tag: the browser's first, else a fixed one", () => {
  // The browser's own regional entry for the AI locale wins, in the browser's order.
  assert.equal(speechLang("en", ["fr-FR", "en", "en-GB", "en-US"]), "en-GB");
  assert.equal(speechLang("ar", ["ar-SA", "en-US"]), "ar-SA");
  assert.equal(speechLang("ru", ["RU-ru"]), "RU-ru");
  // A bare "en" or another language is not a regional tag for it: the fallback.
  assert.equal(speechLang("en", ["en", "fr-FR"]), "en-US");
  assert.equal(speechLang("ar", []), "ar-AE");
  assert.equal(speechLang("ru"), "ru-RU");
  // "es-…" never matches "en"; a non-string entry is skipped.
  assert.equal(speechLang("en", [3, "enx-US", "es-ES"]), "en-US");
  // A locale with no fallback keeps what it was given.
  assert.equal(speechLang("xx", []), "xx");
});

test("onDeviceSpeechPacks turns a thrown check into a rejection", async () => {
  const packs = onDeviceSpeechPacks({
    SpeechRecognition: Object.assign(function () {}, {
      available() {
        throw new TypeError("bad options");
      },
    }),
  });
  assert.ok(packs);
  await assert.rejects(packs.available(speechOptions("en")), TypeError);
});
