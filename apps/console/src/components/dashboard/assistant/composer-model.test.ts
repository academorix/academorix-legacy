import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dictationProblem,
  insertMention,
  mentionAt,
  mentionHits,
  micState,
  onDeviceRecognition,
  onDeviceSpeech,
  onDeviceSpeechPacks,
  packStatus,
  prefetchTags,
  saveDataOn,
  speechLang,
  speechOptions,
  speechPacksEnv,
  SpeechPacks,
  type OnDeviceSpeechOptions,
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

test("packStatus: ready, fetchable, or unsupported; anything unknown is unsupported", () => {
  assert.equal(packStatus("available", true), "ready");
  assert.equal(packStatus("available", false), "ready");
  assert.equal(packStatus("downloadable", true), "downloadable");
  assert.equal(packStatus("downloading", true), "downloading");
  assert.equal(packStatus("unavailable", true), "unsupported");
  // A pack the browser can't fetch never falls back to anything: no microphone.
  assert.equal(packStatus("downloadable", false), "unsupported");
  assert.equal(packStatus("downloading", false), "unsupported");
  // A failed check or an answer this code doesn't know: no microphone either.
  assert.equal(packStatus(undefined, true), "unsupported");
  assert.equal(packStatus("maybe", true), "unsupported");
});

test("micState: normal while ready or fetchable, a ring while downloading, else hidden", () => {
  assert.equal(micState("ready"), "ready");
  assert.equal(micState("downloadable"), "ready");
  assert.equal(micState("needsGesture"), "ready");
  assert.equal(micState("downloading"), "downloading");
  assert.equal(micState("unsupported"), "unsupported");
  assert.equal(micState("checking"), "checking");
});

/** A fake `available()` / `install()` pair that records every call and settles on demand. */
function fakePacks(answers: Record<string, unknown>) {
  const calls: [string, OnDeviceSpeechOptions][] = [];
  const pending: { tag: string; settle: (v: unknown) => void; fail: (e: unknown) => void }[] = [];
  const packs = {
    available: (o: OnDeviceSpeechOptions) => {
      calls.push(["available", o]);
      return Promise.resolve(answers[o.langs[0] ?? ""]);
    },
    install: (o: OnDeviceSpeechOptions) => {
      calls.push(["install", o]);
      return new Promise<unknown>((settle, fail) =>
        pending.push({ tag: o.langs[0] ?? "", settle, fail }),
      );
    },
  };
  const installs = () => calls.filter(([name]) => name === "install").map(([, o]) => o.langs[0]);
  const checks = () => calls.filter(([name]) => name === "available").map(([, o]) => o.langs[0]);
  return { packs, calls, pending, installs, checks };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("SpeechPacks: available → downloading → ready, fetched quietly on the device", async () => {
  const f = fakePacks({ "ar-AE": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  const seen: string[] = [];
  p.subscribe(() => seen.push(p.status("ar-AE")));
  assert.equal(micState(p.status("ar-AE")), "checking");
  const done = p.prepare(["ar-AE"]);
  await tick();
  assert.equal(micState(p.status("ar-AE")), "downloading");
  f.pending[0]?.settle(true);
  await done;
  assert.equal(micState(p.status("ar-AE")), "ready");
  assert.deepEqual(seen, ["downloadable", "downloading", "ready"]);
  // Every call asks for one language, on the device only.
  assert.ok(f.calls.every(([, o]) => o.processLocally === true && o.langs.length === 1));
});

test("SpeechPacks: an unavailable language hides the mic and is never fetched", async () => {
  const f = fakePacks({ "ml-IN": "unavailable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  await p.prepare(["ml-IN"]);
  assert.equal(micState(p.status("ml-IN")), "unsupported");
  assert.equal(await p.fetchNow("ml-IN"), false);
  assert.deepEqual(f.installs(), []);
});

test("SpeechPacks: an installed language is ready at once, nothing fetched", async () => {
  const f = fakePacks({ "en-US": "available" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  await p.prepare(["en-US"]);
  assert.equal(micState(p.status("en-US")), "ready");
  assert.deepEqual(f.installs(), []);
});

test("SpeechPacks: a failed press fetch leaves the pack for the next press", async () => {
  const f = fakePacks({ "fr-FR": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: true });
  await p.prepare(["fr-FR"]);
  const press = p.fetchNow("fr-FR");
  await tick();
  f.pending[0]?.fail(new Error("network"));
  assert.equal(await press, false);
  assert.equal(p.status("fr-FR"), "downloadable");
  assert.equal(micState(p.status("fr-FR")), "ready");
});

test("SpeechPacks: Save-Data checks but never fetches ahead; the press still can", async () => {
  const f = fakePacks({ "es-ES": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: true });
  await p.prepare(["es-ES"]);
  await p.interact();
  assert.deepEqual(f.installs(), []);
  assert.equal(micState(p.status("es-ES")), "ready");
  const press = p.fetchNow("es-ES");
  await tick();
  f.pending[0]?.settle(true);
  assert.equal(await press, true);
  assert.deepEqual(f.installs(), ["es-ES"]);
});

test("SpeechPacks: switching language fetches the new language only", async () => {
  const f = fakePacks({ "en-US": "downloadable", "de-DE": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  const first = p.prepare(["en-US"]);
  await tick();
  f.pending[0]?.settle(true);
  await first;
  const second = p.prepare(["de-DE"]);
  await tick();
  f.pending[1]?.settle(true);
  await second;
  assert.deepEqual(f.installs(), ["en-US", "de-DE"]);
  // Back to English: already known, so no new check and no new fetch.
  await p.prepare(["en-US"]);
  assert.deepEqual(f.checks(), ["en-US", "de-DE"]);
  assert.deepEqual(f.installs(), ["en-US", "de-DE"]);
});

test("SpeechPacks: the member's and the academy's languages, never more, one fetch each", async () => {
  assert.deepEqual(prefetchTags("en-GB", "ar-AE"), ["en-GB", "ar-AE"]);
  assert.deepEqual(prefetchTags("ar-AE", "AR-ae"), ["ar-AE"]);
  assert.deepEqual(prefetchTags("ru-RU", null), ["ru-RU"]);
  assert.deepEqual(prefetchTags("ru-RU"), ["ru-RU"]);
  const f = fakePacks({ "en-GB": "downloadable", "ar-AE": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  // The panel's effect can run twice (React strict mode): still one check and one fetch per language.
  const runs = [p.prepare(prefetchTags("en-GB", "ar-AE")), p.prepare(["en-GB", "ar-AE"])];
  await tick();
  for (const x of f.pending) x.settle(true);
  await Promise.all(runs);
  assert.deepEqual(f.checks(), ["en-GB", "ar-AE"]);
  assert.deepEqual(f.installs(), ["en-GB", "ar-AE"]);
});

test("SpeechPacks: a fetch that needs a gesture runs on the first interaction", async () => {
  const f = fakePacks({ "tr-TR": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  const quiet = p.prepare(["tr-TR"]);
  await tick();
  f.pending[0]?.fail(Object.assign(new Error("needs activation"), { name: "NotAllowedError" }));
  await quiet;
  assert.equal(p.status("tr-TR"), "needsGesture");
  // The mic looks normal meanwhile; nothing waits for it to be pressed.
  assert.equal(micState(p.status("tr-TR")), "ready");
  const click = p.interact();
  await tick();
  assert.equal(micState(p.status("tr-TR")), "downloading");
  f.pending[1]?.settle(true);
  await click;
  assert.equal(p.status("tr-TR"), "ready");
  // Later interactions find nothing waiting: no further fetch.
  await p.interact();
  assert.deepEqual(f.installs(), ["tr-TR", "tr-TR"]);
});

test("SpeechPacks: a quiet fetch the browser turns down gets one try on interaction", async () => {
  const f = fakePacks({ "fa-IR": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  const quiet = p.prepare(["fa-IR"]);
  await tick();
  f.pending[0]?.settle(false);
  await quiet;
  assert.equal(p.status("fa-IR"), "needsGesture");
  const click = p.interact();
  await tick();
  f.pending[1]?.settle(false);
  await click;
  assert.equal(p.status("fa-IR"), "downloadable");
  await p.interact();
  assert.deepEqual(f.installs(), ["fa-IR", "fa-IR"]);
});

test("the mic is hidden when the browser can't keep recognition on the device", async () => {
  // Safari / Firefox style: a recogniser (or a pack check) without `processLocally`.
  const cloudOnly = Object.assign(function () {}, {
    available: () => Promise.resolve("available"),
    install: () => Promise.resolve(true),
  });
  const env = speechPacksEnv({ webkitSpeechRecognition: cloudOnly }, {});
  assert.equal(env.packs, null);
  assert.equal(onDeviceRecognition({ webkitSpeechRecognition: cloudOnly }), null);
  const p = new SpeechPacks(env);
  await p.prepare(["en-US"]);
  assert.equal(micState(p.status("en-US")), "unsupported");
  assert.equal(await p.fetchNow("en-US"), false);
  // A browser that can stay on the device gets its packs.
  const local = Object.assign(function () {}, {
    prototype: { processLocally: false },
    available: () => Promise.resolve("available"),
  });
  const ok = speechPacksEnv({ SpeechRecognition: local }, { connection: { saveData: true } });
  assert.ok(ok.packs);
  assert.equal(ok.saveData, true);
  assert.equal(onDeviceRecognition({ SpeechRecognition: local }), local);
});

test("saveDataOn reads navigator.connection.saveData, false when absent", () => {
  assert.equal(saveDataOn({ connection: { saveData: true } }), true);
  assert.equal(saveDataOn({ connection: { saveData: false } }), false);
  assert.equal(saveDataOn({ connection: { saveData: "yes" } }), false);
  assert.equal(saveDataOn({ connection: null }), false);
  assert.equal(saveDataOn({}), false);
  assert.equal(saveDataOn(undefined), false);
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
  // Every UI language has a tag; the language subtag is read whole ("fil" is Filipino, not "fi").
  assert.equal(speechLang("fil", []), "fil-PH");
  assert.equal(speechLang("fil", ["fi-FI"]), "fil-PH");
  assert.equal(speechLang("zh-Hans", []), "zh-CN");
  assert.equal(speechLang("de", ["de-AT"]), "de-AT");
  // A locale that names its region is already a pack's tag.
  assert.equal(speechLang("pt-BR", ["pt-PT"]), "pt-BR");
  for (const l of [
    "en",
    "ar",
    "hi",
    "ur",
    "bn",
    "ml",
    "fil",
    "fa",
    "ru",
    "zh-Hans",
    "fr",
    "es",
    "pt-BR",
    "de",
    "tr",
  ])
    assert.match(speechLang(l, []), /^[a-z]{2,3}-[A-Z]{2}$/);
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
