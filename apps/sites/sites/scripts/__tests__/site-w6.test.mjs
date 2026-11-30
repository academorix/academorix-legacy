/**
 * Wave 6 on the public site (16 Nov 2026): the code step after a details post is reached by the
 * client (the action answers the address; a redirect inside a server action renders its target
 * without the host rewrite and answered "Page not found"), counted words follow each language's
 * plural forms, and landmarks are named by catalogue phrases.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { plural } from "../../src/functions/words.function.ts";
import { SEED_ENTRIES } from "../fixtures/words.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");

/** The counted phrase `key` of `locale` as the Plural object the consumers read. */
const forms = (key, locale) =>
  Object.fromEntries(
    SEED_ENTRIES.filter((e) => e.key.startsWith(`${key}.`)).map((e) => [
      e.key.slice(key.length + 1),
      e[locale],
    ]),
  );

test("counted words: Arabic keeps its six forms, Russian its three, English two", () => {
  const coaches = (l, n) => plural(l, forms("content.coachCount", l), n);
  assert.equal(coaches("en", 1), "1 coach");
  assert.equal(coaches("en", 4), "4 coaches");
  assert.equal(coaches("ar", 1), "مدرب واحد");
  assert.equal(coaches("ar", 2), "مدربان");
  assert.equal(coaches("ar", 3), "3 مدربين");
  assert.equal(coaches("ar", 11), "11 مدربًا");
  assert.equal(coaches("ru", 1), "1 тренер");
  assert.equal(coaches("ru", 3), "3 тренера");
  assert.equal(coaches("ru", 5), "5 тренеров");
  assert.equal(coaches("ru", 21), "21 тренер");
  const none = (l, n) => plural(l, forms("results.noRecent", l), n);
  assert.equal(none("en", 1), "No results in the last week.");
  assert.equal(none("ru", 2), "За последние 2 недели результатов нет.");
});

test("every counted phrase has the one, two, few, many and other forms in all three languages", () => {
  const keys = [
    "content.coachCount",
    "content.sessions",
    "content.photos",
    "content.programmes",
    "content.sportsCount",
    "content.branchesCount",
    "news.posts",
    "news.readMinutes",
    "results.teams",
    "results.noRecent",
    "results.playedCount.match",
    "results.playedCount.festival",
    "results.playedCount.event",
  ];
  for (const k of keys)
    for (const l of ["en", "ar", "ru"])
      for (const f of ["one", "two", "few", "many", "other"])
        assert.ok(forms(k, l)[f], `${k}.${f} in ${l}`);
});

test("the sections and parts read counted words through plural(), never a fill with a singular special case", () => {
  for (const [file, key] of [
    [["sections", "coaches.tsx"], "c.coachCount"],
    [["sections", "schedule.tsx"], "c.sessions"],
    [["sections", "gallery.tsx"], "c.photos"],
    [["sections", "programmes.tsx"], "c.programmes"],
    [["sections", "programmes.tsx"], "c.sportsCount"],
    [["sections", "programmes.tsx"], "c.branchesCount"],
    [["sections", "news.tsx"], "w.posts"],
    [["sections", "results.tsx"], "w.teams"],
    [["sections", "results.tsx"], "w.noRecent"],
    [["news", "parts.tsx"], "w.readMinutes"],
    [["results", "parts.tsx"], "w.playedCount[unit]"],
  ]) {
    const src = read("src", "components", "site", ...file);
    assert.ok(
      src.includes(`plural(ctx.locale, ${key},`),
      `${file.join("/")} counts ${key} with plural()`,
    );
  }
});

test("a details post made by script answers the next address; one without script is a 303", () => {
  const actions = read("src", "components", "site", "booking-forms", "actions.ts");
  assert.match(
    actions,
    /if \(str\(fd, "js"\) === "1"\) return \{ error: null, fields: \[\], stamp: null, n, next \}/,
  );
  assert.match(actions, /redirect\(next\);/);
  const move = read("src", "components", "site", "booking-forms", "move-on.ts");
  assert.match(move, /fd\.set\("js", "1"\)/);
  assert.match(move, /router\.push\(next\)/);
  for (const f of ["details-form.tsx", "enquiry-form.tsx", "register-form.tsx"]) {
    const src = read("src", "components", "site", "booking-forms", f);
    assert.match(src, /useMoveOn\(state\.next\)/, `${f} moves on`);
    assert.match(src, /action\(scripted\(el\)\)/, `${f} posts by script`);
  }
});

test("the announcement bar and the sticky bar are named by catalogue phrases", () => {
  const frame = read("src", "components", "site", "frame.tsx");
  assert.match(frame, /aria-label=\{ctx\.frame\.announcementLabel\}/);
  assert.match(frame, /aria-label=\{ctx\.frame\.stickyLabel\}/);
  const keys = SEED_ENTRIES.map((e) => e.key);
  assert.ok(keys.includes("frame.announcementLabel") && keys.includes("frame.stickyLabel"));
});
