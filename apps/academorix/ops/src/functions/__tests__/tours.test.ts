import assert from "node:assert/strict";
import { test } from "node:test";

import type { PlatformTour, PlatformTourRecord } from "@academorix/domain";

import {
  addSlide,
  audienceOptions,
  bumpVersion,
  canAddSlide,
  filterTours,
  forSave,
  isDirty,
  moveSlide,
  nextSlideKey,
  patchSlide,
  pictureLabel,
  previewWords,
  removeSlide,
  russianMayBeStale,
  setCtaLabel,
  setWords,
  storedCount,
  toTour,
  tourTitle,
} from "../tours.function.ts";

const slide = (n: number) => ({
  key: `s${n}`,
  picture: "venue",
  scene: null,
  spotlight: null,
  text: { en: { title: `T${n}`, body: `B${n}` }, ar: { title: `ع${n}`, body: `ن${n}` } },
  keys: { title: `story.x.s${n}.title`, body: `story.x.s${n}.body` },
  cta: null,
});
const tour = (o: Partial<PlatformTour> = {}): PlatformTour => ({
  id: "console.people",
  kind: "story",
  app: "console",
  surface: "people",
  version: 1,
  module: "athletes",
  audience: ["coach"],
  order: 10,
  enabled: true,
  href: null,
  release: null,
  slides: [slide(1), slide(2), slide(3)],
  ...o,
});
const record = (o: Partial<PlatformTourRecord> = {}): PlatformTourRecord => ({
  ...tour(),
  stored: false,
  updatedAt: null,
  ...o,
});

test("filterTours narrows by app, kind and a search over id, surface, roles and titles", () => {
  const all = [
    record(),
    record({
      id: "mobile.coach.today",
      app: "mobile",
      surface: "mobile:coach:today",
      audience: ["coach"],
    }),
    record({ id: "welcome.console", kind: "welcome", surface: "", audience: [], module: null }),
  ];
  assert.equal(filterTours(all, { app: "all", kind: "all", query: "" }).length, 3);
  assert.deepEqual(
    filterTours(all, { app: "mobile", kind: "all", query: "" }).map((t) => t.id),
    ["mobile.coach.today"],
  );
  assert.deepEqual(
    filterTours(all, { app: "all", kind: "welcome", query: "" }).map((t) => t.id),
    ["welcome.console"],
  );
  assert.equal(filterTours(all, { app: "all", kind: "all", query: " T2 " }).length, 3);
  assert.equal(filterTours(all, { app: "all", kind: "all", query: "athletes" }).length, 2);
  assert.equal(filterTours(all, { app: "all", kind: "all", query: "zzz" }).length, 0);
});

test("toTour strips what the list adds; isDirty compares the rest", () => {
  const r = record({ stored: true, updatedAt: "2026-11-19T10:00:00Z" });
  const t = toTour(r);
  assert.equal("stored" in t, false);
  assert.equal(isDirty(t, toTour(r)), false);
  assert.equal(isDirty(t, { ...t, enabled: false }), true);
  // A copy: editing it never touches the loaded record.
  t.slides[0]!.text.en.title = "changed";
  assert.equal(r.slides[0]!.text.en.title, "T1");
});

test("slides: add up to the limit, remove down to one, move inside the ends", () => {
  let t = tour();
  assert.equal(nextSlideKey(t.slides), "s4");
  t = addSlide(t);
  assert.deepEqual(
    t.slides.map((s) => s.key),
    ["s1", "s2", "s3", "s4"],
  );
  assert.equal(t.slides[3]!.picture, null);
  t = addSlide(t);
  assert.equal(canAddSlide(t), false);
  assert.equal(addSlide(t).slides.length, 5);
  assert.equal(canAddSlide(tour({ kind: "whats_new" })), true);

  t = removeSlide(t, "s2");
  assert.deepEqual(
    t.slides.map((s) => s.key),
    ["s1", "s3", "s4", "s5"],
  );
  // The next key never repeats one in use.
  assert.equal(nextSlideKey(t.slides), "s6");
  assert.equal(removeSlide(tour({ slides: [slide(1)] }), "s1").slides.length, 1);

  const moved = moveSlide(tour(), "s1", 1);
  assert.deepEqual(
    moved.slides.map((s) => s.key),
    ["s2", "s1", "s3"],
  );
  assert.equal(moveSlide(tour(), "s1", -1).slides[0]!.key, "s1");
  assert.equal(moveSlide(tour(), "s3", 1).slides[2]!.key, "s3");
});

test("setWords: English drops the code keys, Arabic keeps them", () => {
  const ar = setWords(tour(), "s1", "ar", "title", "جديد");
  assert.equal(ar.slides[0]!.text.ar.title, "جديد");
  assert.ok(ar.slides[0]!.keys);
  const en = setWords(tour(), "s1", "en", "body", "New body");
  assert.equal(en.slides[0]!.text.en.body, "New body");
  assert.equal(en.slides[0]!.keys, null);
  // Other slides stay as they were.
  assert.ok(en.slides[1]!.keys);
});

test("patchSlide changes one slide's picture, scene and spotlight", () => {
  const t = patchSlide(tour(), "s2", {
    picture: "goal",
    scene: "people.list",
    spotlight: "header.search",
  });
  assert.deepEqual(
    [t.slides[1]!.picture, t.slides[1]!.scene, t.slides[1]!.spotlight],
    ["goal", "people.list", "header.search"],
  );
  assert.equal(t.slides[0]!.picture, "venue");
});

test("setCtaLabel changes the label in one language and drops the label key for English", () => {
  const t = tour();
  t.slides[2]!.cta = {
    id: "go",
    kind: "route",
    href: "/people",
    label: { en: "Open", ar: "افتح" },
    labelKey: "story.x.cta.go",
  };
  const ar = setCtaLabel(t, "s3", "ar", "افتح الآن");
  assert.equal(ar.slides[2]!.cta?.label.ar, "افتح الآن");
  assert.equal(ar.slides[2]!.cta?.labelKey, "story.x.cta.go");
  const en = setCtaLabel(t, "s3", "en", "Go");
  assert.equal(en.slides[2]!.cta?.labelKey, null);
  // A slide without a CTA is left alone.
  assert.equal(setCtaLabel(t, "s1", "en", "x").slides[0]!.cta, null);
});

test("bumpVersion, audienceOptions, pictureLabel, tourTitle and storedCount", () => {
  assert.equal(bumpVersion(tour()).version, 2);
  assert.deepEqual(
    audienceOptions(
      [
        { app: "console", audience: ["owner", "coach"] },
        { app: "mobile", audience: ["family"] },
        { app: "console", audience: [] },
      ],
      "console",
      ["finance"],
    ),
    ["coach", "finance", "owner"],
  );
  assert.equal(pictureLabel("welcome-family"), "Welcome family");
  assert.equal(tourTitle(tour()), "T1");
  assert.equal(tourTitle({ id: "x", slides: [] }), "x");
  assert.equal(storedCount([record(), record({ stored: true })]), 1);
});

test("Russian words: written from nothing, dropped when empty, kept when half-written", () => {
  // A slide with no Russian gets a whole Russian entry from one field.
  const typed = setWords(tour(), "s1", "ru", "title", "Люди");
  assert.deepEqual(typed.slides[0]!.text.ru, { title: "Люди", body: "" });
  // Russian, like Arabic, keeps the code keys.
  assert.ok(typed.slides[0]!.keys);

  const cleared = setWords(typed, "s1", "ru", "title", "  ");
  const saved = forSave(cleared);
  assert.equal("ru" in saved.slides[0]!.text, false);
  assert.deepEqual(saved.slides[0]!.text.en, { title: "T1", body: "B1" });
  // Dropping the empty Russian makes an untouched draft equal to the loaded tour again.
  assert.equal(isDirty(tour(), saved), false);
  // Half-written Russian is kept, so the check can name it.
  assert.deepEqual(forSave(typed).slides[0]!.text.ru, { title: "Люди", body: "" });

  const t = tour();
  t.slides[2]!.cta = {
    id: "go",
    kind: "route",
    href: "/people",
    label: { en: "Open", ar: "افتح" },
    labelKey: "story.x.cta.go",
  };
  const ru = setCtaLabel(t, "s3", "ru", "Открыть");
  assert.equal(ru.slides[2]!.cta?.label.ru, "Открыть");
  assert.equal(ru.slides[2]!.cta?.labelKey, "story.x.cta.go");
  assert.equal("ru" in forSave(setCtaLabel(ru, "s3", "ru", "")).slides[2]!.cta!.label, false);
  assert.equal(forSave(ru).slides[2]!.cta?.label.ru, "Открыть");
});

test("russianMayBeStale: English changed, Russian left as it was", () => {
  const loaded = tour();
  loaded.slides[0]!.text.ru = { title: "Т1", body: "Б1" };
  assert.equal(russianMayBeStale(loaded, loaded, "s1"), false);
  const en = setWords(loaded, "s1", "en", "body", "New body");
  assert.equal(russianMayBeStale(loaded, en, "s1"), true);
  // Updating the Russian too clears the hint; so does emptying it.
  assert.equal(russianMayBeStale(loaded, setWords(en, "s1", "ru", "body", "Новый"), "s1"), false);
  const emptied = setWords(setWords(en, "s1", "ru", "title", ""), "s1", "ru", "body", "");
  assert.equal(russianMayBeStale(loaded, emptied, "s1"), false);
  // No Russian on the slide, or a slide added since loading: nothing to go stale.
  assert.equal(russianMayBeStale(loaded, setWords(loaded, "s2", "en", "title", "X"), "s2"), false);
  const added = addSlide(loaded);
  assert.equal(russianMayBeStale(loaded, added, added.slides[3]!.key), false);

  // The button's English label changing with its Russian label unchanged counts too.
  const withCta = tour();
  withCta.slides[2]!.cta = {
    id: "go",
    kind: "action",
    action: "open",
    label: { en: "Open", ar: "افتح", ru: "Открыть" },
    labelKey: null,
  };
  assert.equal(russianMayBeStale(withCta, setCtaLabel(withCta, "s3", "en", "Go"), "s3"), true);
});

test("previewWords shows what a Russian viewer gets: own words, the app's keys, or English", () => {
  const s = slide(1);
  assert.deepEqual(previewWords(s, "ar"), { words: s.text.ar, from: "own" });
  assert.deepEqual(previewWords(s, "ru"), { words: s.text.en, from: "keys" });
  assert.equal(previewWords({ ...s, keys: null }, "ru").from, "english");
  const ru = { ...s, text: { ...s.text, ru: { title: "Т", body: "Б" } } };
  assert.deepEqual(previewWords(ru, "ru"), { words: { title: "Т", body: "Б" }, from: "own" });
  // Empty Russian counts as none.
  assert.equal(
    previewWords({ ...s, text: { ...s.text, ru: { title: "", body: "" } } }, "ru").from,
    "keys",
  );
});
