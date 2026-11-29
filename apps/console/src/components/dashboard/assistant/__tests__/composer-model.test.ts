import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DICTATION_FADE_MS,
  DICTATION_READY_MS,
  dictationChoices,
  dictationJobRunning,
  dictationJobsRunning,
  dictationJobVisibility,
  dictationPercent,
  dictationProblem,
  dictationSideKey,
  dictationTag,
  downloadFraction,
  installedJobState,
  insertMention,
  mentionAt,
  mentionHits,
  micState,
  nextDictationJobChange,
  onDeviceRecognition,
  onDeviceSpeech,
  onDeviceSpeechPacks,
  packStatus,
  prefetchTags,
  readDictationSide,
  saveDataOn,
  speechLang,
  speechLanguageName,
  speechOptions,
  speechPacksEnv,
  SpeechPacks,
  writeDictationSide,
  type DictationJob,
  type DictationSideStorage,
  type OnDeviceSpeechOptions,
  type PackStatus,
} from "../composer-model.ts";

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
  const pending: {
    tag: string;
    settle: (v: unknown) => void;
    fail: (e: unknown) => void;
    /** What the browser would report as download progress, when it reports any. */
    progress: ((fraction: number) => void) | undefined;
  }[] = [];
  const packs = {
    available: (o: OnDeviceSpeechOptions) => {
      calls.push(["available", o]);
      return Promise.resolve(answers[o.langs[0] ?? ""]);
    },
    install: (o: OnDeviceSpeechOptions, progress?: (fraction: number) => void) => {
      calls.push(["install", o]);
      return new Promise<unknown>((settle, fail) =>
        pending.push({ tag: o.langs[0] ?? "", settle, fail, progress }),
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

/* The pack download as a background job entry (client-only; the jobs surfaces read it). */

/** A clock the test moves by hand. */
function clock(start = 1_000) {
  let at = start;
  return { now: () => at, move: (ms: number) => (at += ms) };
}

const only = (p: SpeechPacks, tag: string): DictationJob => {
  const job = p.jobs().find((j) => j.tag === tag);
  assert.ok(job, `no entry for ${tag}`);
  return job;
};

test("downloadFraction reads real progress only, never a guess", () => {
  assert.equal(downloadFraction({ loaded: 0.25, total: 1 }), 0.25);
  assert.equal(downloadFraction({ loaded: 50, total: 200, lengthComputable: true }), 0.25);
  assert.equal(downloadFraction({ loaded: 300, total: 200 }), 1);
  // No total, a zero total, a total the browser says it can't compute, or junk: no number.
  assert.equal(downloadFraction({ loaded: 0.5 }), null);
  assert.equal(downloadFraction({ loaded: 5, total: 0 }), null);
  assert.equal(downloadFraction({ loaded: 5, total: 10, lengthComputable: false }), null);
  assert.equal(downloadFraction({ loaded: "5", total: 10 }), null);
  assert.equal(downloadFraction({ loaded: Number.NaN, total: 10 }), null);
  assert.equal(downloadFraction({ loaded: -1, total: 10 }), null);
  assert.equal(downloadFraction(null), null);
});

test("onDeviceSpeechPacks hands install() a progress monitor only when progress is wanted", async () => {
  const seen: unknown[] = [];
  const events: ((e: unknown) => void)[] = [];
  const Rec = Object.assign(function () {}, {
    available: () => Promise.resolve("downloadable"),
    install(o: unknown) {
      seen.push(o);
      if (typeof o === "object" && o !== null && "monitor" in o && typeof o.monitor === "function")
        o.monitor({
          addEventListener: (type: string, listener: (e: unknown) => void) => {
            if (type === "downloadprogress") events.push(listener);
          },
        });
      return Promise.resolve(true);
    },
  });
  const packs = onDeviceSpeechPacks({ SpeechRecognition: Rec });
  assert.ok(packs?.install);
  await packs.install(speechOptions("ar-AE"));
  // Without a listener the options are exactly the language, on the device.
  assert.deepEqual(seen[0], { langs: ["ar-AE"], processLocally: true });
  const heard: number[] = [];
  await packs.install(speechOptions("ar-AE"), (f) => heard.push(f));
  assert.equal(events.length, 1);
  events[0]?.({ loaded: 0.4, total: 1 });
  events[0]?.({ loaded: 3 });
  assert.deepEqual(heard, [0.4]);
});

test("job entry: downloading with no reported progress is indeterminate, then ready fades", async () => {
  const f = fakePacks({ "ar-AE": "downloadable" });
  const c = clock();
  const p = new SpeechPacks({ packs: f.packs, saveData: false, now: c.now });
  assert.deepEqual(p.jobs(), []);
  const done = p.prepare(["ar-AE"]);
  await tick();
  const downloading = only(p, "ar-AE");
  assert.equal(downloading.state, "downloading");
  assert.equal(dictationJobRunning(downloading), true);
  // The browser reported nothing: no percentage at all (an indeterminate bar).
  assert.equal(dictationPercent(downloading), null);
  // The mic reads the same model: the ring.
  assert.equal(micState(p.status("ar-AE")), "downloading");
  c.move(2_000);
  f.pending[0]?.settle(true);
  await done;
  const ready = only(p, "ar-AE");
  assert.equal(ready.state, "ready");
  assert.equal(ready.settledAt, 3_000);
  assert.equal(dictationJobRunning(ready), false);
  assert.equal(dictationPercent(ready), null);
  assert.equal(micState(p.status("ar-AE")), "ready");
  // "Dictation ready" stays a few seconds, fades, then goes.
  assert.equal(dictationJobVisibility(ready, 3_000), "shown");
  assert.equal(nextDictationJobChange([ready], 3_000), DICTATION_READY_MS - DICTATION_FADE_MS);
  assert.equal(
    dictationJobVisibility(ready, 3_000 + DICTATION_READY_MS - DICTATION_FADE_MS),
    "fading",
  );
  assert.equal(
    nextDictationJobChange([ready], 3_000 + DICTATION_READY_MS - DICTATION_FADE_MS),
    DICTATION_FADE_MS,
  );
  assert.equal(dictationJobVisibility(ready, 3_000 + DICTATION_READY_MS), "hidden");
  assert.equal(nextDictationJobChange([ready], 3_000 + DICTATION_READY_MS), null);
});

test("job entry: a real reported percentage, and only while downloading", async () => {
  const f = fakePacks({ "fr-FR": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  const done = p.prepare(["fr-FR"]);
  await tick();
  f.pending[0]?.progress?.(0.426);
  assert.equal(only(p, "fr-FR").progress, 0.426);
  assert.equal(dictationPercent(only(p, "fr-FR")), 43);
  f.pending[0]?.settle(true);
  await done;
  // A late report after the end changes nothing; a finished entry shows no percent.
  f.pending[0]?.progress?.(0.9);
  assert.equal(only(p, "fr-FR").progress, null);
  assert.equal(dictationPercent(only(p, "fr-FR")), null);
});

test("job entry: queued while the browser waits for a gesture, then downloads on interaction", async () => {
  const f = fakePacks({ "tr-TR": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  const quiet = p.prepare(["tr-TR"]);
  await tick();
  f.pending[0]?.fail(Object.assign(new Error("needs activation"), { name: "NotAllowedError" }));
  await quiet;
  const queued = only(p, "tr-TR");
  assert.equal(queued.state, "queued");
  assert.equal(dictationJobRunning(queued), true);
  assert.equal(dictationPercent(queued), null);
  assert.equal(dictationJobVisibility(queued, Number.MAX_SAFE_INTEGER), "shown");
  const click = p.interact();
  await tick();
  assert.equal(only(p, "tr-TR").state, "downloading");
  f.pending[1]?.settle(true);
  await click;
  assert.equal(only(p, "tr-TR").state, "ready");
});

test("job entry: a failed download fails once, is heard for the toast, and Retry runs install again", async () => {
  const f = fakePacks({ "es-ES": "downloadable" });
  const c = clock(10);
  const p = new SpeechPacks({ packs: f.packs, saveData: false, now: c.now });
  const failures: string[] = [];
  p.onFailure((tag) => failures.push(tag));
  const quiet = p.prepare(["es-ES"]);
  await tick();
  f.pending[0]?.fail(new Error("network"));
  await quiet;
  const failed = only(p, "es-ES");
  assert.equal(failed.state, "failed");
  assert.equal(failed.settledAt, 10);
  assert.equal(dictationJobRunning(failed), false);
  assert.equal(dictationPercent(failed), null);
  // A failure stays on the list until dismissed (it never fades like ready).
  assert.equal(dictationJobVisibility(failed, 10 + DICTATION_READY_MS * 10), "shown");
  assert.deepEqual(failures, ["es-ES"]);
  // The mic stays pressable: the next press (or Retry) fetches again.
  assert.equal(micState(p.status("es-ES")), "ready");
  p.dismiss("es-ES");
  const retry = p.retry("es-ES");
  await tick();
  // Retry brings the entry back and downloads again.
  assert.equal(only(p, "es-ES").dismissed, false);
  assert.equal(only(p, "es-ES").state, "downloading");
  assert.equal(only(p, "es-ES").settledAt, null);
  f.pending[1]?.settle(true);
  assert.equal(await retry, true);
  assert.equal(only(p, "es-ES").state, "ready");
  assert.deepEqual(f.installs(), ["es-ES", "es-ES"]);
  assert.deepEqual(failures, ["es-ES"]);
});

test("job entry: a turned-down press is a failure; a quiet refusal is only queued", async () => {
  const f = fakePacks({ "fa-IR": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  const failures: string[] = [];
  const stop = p.onFailure((tag) => failures.push(tag));
  const quiet = p.prepare(["fa-IR"]);
  await tick();
  f.pending[0]?.settle(false);
  await quiet;
  assert.equal(only(p, "fa-IR").state, "queued");
  assert.deepEqual(failures, []);
  const click = p.interact();
  await tick();
  f.pending[1]?.settle(false);
  await click;
  assert.equal(only(p, "fa-IR").state, "failed");
  assert.deepEqual(failures, ["fa-IR"]);
  // An unsubscribed listener hears no more.
  stop();
  const press = p.fetchNow("fa-IR");
  await tick();
  f.pending[2]?.fail(new Error("network"));
  await press;
  assert.deepEqual(failures, ["fa-IR"]);
});

test("job entry: dismissing hides it and the download carries on to ready", async () => {
  const f = fakePacks({ "de-DE": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  const done = p.prepare(["de-DE"]);
  await tick();
  p.dismiss("de-DE");
  const hidden = only(p, "de-DE");
  assert.equal(hidden.dismissed, true);
  assert.equal(hidden.state, "downloading");
  assert.equal(dictationJobVisibility(hidden, 0), "hidden");
  // Still running, and the mic still shows its ring from the same model.
  assert.equal(micState(p.status("de-DE")), "downloading");
  f.pending[0]?.settle(true);
  await done;
  assert.equal(p.status("de-DE"), "ready");
  assert.equal(only(p, "de-DE").state, "ready");
  assert.equal(only(p, "de-DE").dismissed, true);
  assert.deepEqual(f.installs(), ["de-DE"]);
  // Dismissing a language with no entry does nothing.
  p.dismiss("xx-XX");
  assert.equal(p.jobs().length, 1);
});

test("job entry: not supported when the device can't recognise the language; no entry when installed", async () => {
  const f = fakePacks({ "ml-IN": "unavailable", "en-US": "available" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  const failures: string[] = [];
  p.onFailure((tag) => failures.push(tag));
  await p.prepare(["ml-IN", "en-US"]);
  assert.deepEqual(
    p.jobs().map((j) => [j.tag, j.state]),
    [["ml-IN", "unsupported"]],
  );
  const unsupported = only(p, "ml-IN");
  assert.equal(dictationJobRunning(unsupported), false);
  assert.equal(dictationPercent(unsupported), null);
  assert.equal(micState(p.status("ml-IN")), "unsupported");
  assert.deepEqual(failures, []);
  assert.deepEqual(f.installs(), []);
});

test("job entry: a fetch the browser says it can't do is not supported, not a failure", async () => {
  const f = fakePacks({ "bn-BD": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  const failures: string[] = [];
  p.onFailure((tag) => failures.push(tag));
  const quiet = p.prepare(["bn-BD"]);
  await tick();
  f.pending[0]?.fail(Object.assign(new Error("no pack"), { name: "NotSupportedError" }));
  await quiet;
  assert.equal(only(p, "bn-BD").state, "unsupported");
  assert.equal(micState(p.status("bn-BD")), "unsupported");
  assert.deepEqual(failures, []);
});

test("job entry: none without on-device recognition, and none with Save-Data until a press", async () => {
  const none = new SpeechPacks({ packs: null, saveData: false });
  await none.prepare(["en-US"]);
  assert.deepEqual(none.jobs(), []);
  const f = fakePacks({ "pt-BR": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: true });
  await p.prepare(["pt-BR"]);
  assert.deepEqual(p.jobs(), []);
  const press = p.fetchNow("pt-BR");
  await tick();
  assert.equal(only(p, "pt-BR").state, "downloading");
  f.pending[0]?.settle(true);
  await press;
  assert.equal(only(p, "pt-BR").state, "ready");
});

test("jobs() is the same array until an entry changes (useSyncExternalStore)", async () => {
  const f = fakePacks({ "ru-RU": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  const empty = p.jobs();
  assert.equal(p.jobs(), empty);
  const done = p.prepare(["ru-RU"]);
  await tick();
  const first = p.jobs();
  assert.notEqual(first, empty);
  assert.equal(p.jobs(), first);
  f.pending[0]?.settle(true);
  await done;
  assert.notEqual(p.jobs(), first);
});

test("installedJobState maps where a fetch left the pack to the entry's state", () => {
  assert.equal(installedJobState("ready"), "ready");
  assert.equal(installedJobState("needsGesture"), "queued");
  assert.equal(installedJobState("unsupported"), "unsupported");
  assert.equal(installedJobState("downloadable"), "failed");
  assert.equal(installedJobState("downloading"), "downloading");
});

test("speechLanguageName names the language for the reader, else the tag", () => {
  assert.equal(speechLanguageName("ar-AE", "en"), "Arabic");
  assert.equal(speechLanguageName("de-DE", "de"), "Deutsch");
  assert.equal(speechLanguageName("ar-AE", "not a locale!"), "ar-AE");
});

// --- The language chip ---------------------------------------------------------------------------

const statuses =
  (known: Record<string, PackStatus>) =>
  (tag: string): PackStatus =>
    known[tag] ?? "checking";

test("language chip: only when both packs are on the device (all four combinations)", () => {
  const both = statuses({ "en-US": "ready", "ar-AE": "ready" });
  assert.deepEqual(dictationChoices("en-US", "ar-AE", both), ["en-US", "ar-AE"]);
  // One pack installed: no chip, whichever one it is.
  for (const other of [
    "downloadable",
    "downloading",
    "needsGesture",
    "unsupported",
    "checking",
  ] as const) {
    assert.equal(
      dictationChoices("en-US", "ar-AE", statuses({ "en-US": "ready", "ar-AE": other })),
      null,
    );
    assert.equal(
      dictationChoices("en-US", "ar-AE", statuses({ "en-US": other, "ar-AE": "ready" })),
      null,
    );
  }
  // Neither installed.
  assert.equal(
    dictationChoices(
      "en-US",
      "ar-AE",
      statuses({ "en-US": "downloadable", "ar-AE": "downloadable" }),
    ),
    null,
  );
});

test("language chip: none outside an academy or when both are the same language", () => {
  const ready = () => "ready" as const;
  assert.equal(dictationChoices("en-US", null, ready), null);
  assert.equal(dictationChoices("ar-AE", "ar-AE", ready), null);
  // Two regions of one language are still one language: never "English · English".
  assert.equal(dictationChoices("en-GB", "en-US", ready), null);
  assert.equal(dictationChoices("en-US", "EN-gb", ready), null);
});

test("language chip: dictation listens in the academy's language only while chosen and shown", () => {
  const choices = ["en-US", "ar-AE"] as const;
  assert.equal(dictationTag("en-US", choices, "ui"), "en-US");
  assert.equal(dictationTag("en-US", choices, "academy"), "ar-AE");
  // A remembered "academy" with no chip (its pack went) falls back to the UI language.
  assert.equal(dictationTag("en-US", null, "academy"), "en-US");
});

function memoryStorage() {
  const data = new Map<string, string>();
  const storage: DictationSideStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
  return { data, store: () => storage };
}

test("language chip: the choice is remembered per member on the device", () => {
  const m = memoryStorage();
  // Nothing saved: the UI language.
  assert.equal(readDictationSide(m.store, "usr_a"), "ui");
  writeDictationSide(m.store, "usr_a", "academy");
  assert.equal(m.data.get(dictationSideKey("usr_a")), "academy");
  assert.equal(readDictationSide(m.store, "usr_a"), "academy");
  // Another member on the same device keeps their own.
  assert.equal(readDictationSide(m.store, "usr_b"), "ui");
  writeDictationSide(m.store, "usr_a", "ui");
  assert.equal(readDictationSide(m.store, "usr_a"), "ui");
  // A value this code doesn't know is the UI language.
  m.data.set(dictationSideKey("usr_a"), "klingon");
  assert.equal(readDictationSide(m.store, "usr_a"), "ui");
  // No member: nothing read or written, the UI language.
  m.data.clear();
  writeDictationSide(m.store, null, "academy");
  assert.equal(m.data.size, 0);
  assert.equal(readDictationSide(m.store, null), "ui");
});

test("language chip: storage that throws falls back to the UI language and never throws", () => {
  const boom = () => {
    throw new Error("SecurityError");
  };
  // Reaching localStorage throws (blocked site data).
  assert.equal(readDictationSide(boom, "usr_a"), "ui");
  assert.doesNotThrow(() => writeDictationSide(boom, "usr_a", "academy"));
  // getItem / setItem throw (private window, quota).
  const throwing: DictationSideStorage = { getItem: boom, setItem: boom };
  assert.equal(
    readDictationSide(() => throwing, "usr_a"),
    "ui",
  );
  assert.doesNotThrow(() => writeDictationSide(() => throwing, "usr_a", "academy"));
  // No storage at all.
  assert.equal(
    readDictationSide(() => null, "usr_a"),
    "ui",
  );
  assert.doesNotThrow(() => writeDictationSide(() => undefined, "usr_a", "academy"));
});

// --- r2 follow-ups -------------------------------------------------------------------------------

test("job entry: a new download of a hidden language shows its entry again", async () => {
  const f = fakePacks({ "ar-AE": "downloadable" });
  // Save-Data: checked ahead, fetched only from a press.
  const p = new SpeechPacks({ packs: f.packs, saveData: true });
  await p.prepare(["ar-AE"]);
  const first = p.fetchNow("ar-AE");
  f.pending[0]?.settle(false);
  assert.equal(await first, false);
  assert.equal(only(p, "ar-AE").state, "failed");
  p.dismiss("ar-AE");
  assert.equal(dictationJobVisibility(only(p, "ar-AE"), 0), "hidden");
  // The next mic press starts a new download: the entry is back.
  const second = p.fetchNow("ar-AE");
  assert.equal(only(p, "ar-AE").state, "downloading");
  assert.equal(only(p, "ar-AE").dismissed, false);
  assert.equal(dictationJobVisibility(only(p, "ar-AE"), 0), "shown");
  f.pending[1]?.settle(true);
  assert.equal(await second, true);
  assert.deepEqual(f.installs(), ["ar-AE", "ar-AE"]);
});

test("jobs tab: a hidden download that is still running still counts", async () => {
  const f = fakePacks({ "de-DE": "downloadable", "fr-FR": "downloadable" });
  const p = new SpeechPacks({ packs: f.packs, saveData: false });
  const done = p.prepare(["de-DE", "fr-FR"]);
  await tick();
  assert.equal(dictationJobsRunning(p.jobs()), 2);
  p.dismiss("de-DE");
  assert.equal(dictationJobVisibility(only(p, "de-DE"), 0), "hidden");
  assert.equal(dictationJobsRunning(p.jobs()), 2);
  f.pending[0]?.settle(true);
  f.pending[1]?.settle(true);
  await done;
  assert.equal(dictationJobsRunning(p.jobs()), 0);
});

test("reduced motion: the ready row goes at once, with no faded row left holding its space", async () => {
  const f = fakePacks({ "tr-TR": "downloadable" });
  const c = clock(0);
  const p = new SpeechPacks({ packs: f.packs, saveData: false, now: c.now });
  const done = p.prepare(["tr-TR"]);
  await tick();
  f.pending[0]?.settle(true);
  await done;
  const ready = only(p, "tr-TR");
  const fadeStart = DICTATION_READY_MS - DICTATION_FADE_MS;
  // Never "fading" under reduced motion: shown up to the end, then hidden.
  assert.equal(dictationJobVisibility(ready, fadeStart, true), "shown");
  assert.equal(dictationJobVisibility(ready, DICTATION_READY_MS - 1, true), "shown");
  assert.equal(dictationJobVisibility(ready, DICTATION_READY_MS, true), "hidden");
  // One timer, straight to the removal.
  assert.equal(nextDictationJobChange([ready], 0, true), DICTATION_READY_MS);
  assert.equal(nextDictationJobChange([ready], fadeStart, true), DICTATION_FADE_MS);
  assert.equal(nextDictationJobChange([ready], DICTATION_READY_MS, true), null);
  // With motion the fade still runs, on the closing token's 200 ms.
  assert.equal(DICTATION_FADE_MS, 200);
  assert.equal(dictationJobVisibility(ready, fadeStart), "fading");
});
