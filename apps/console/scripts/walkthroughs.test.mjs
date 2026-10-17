#!/usr/bin/env node
/*
 * Spec 053: the console Story Catalogue is well formed and fully translated.
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 * (`defineStories` itself is covered in packages/academorix/domain; this checks the data it is given.)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { NAV } from "../src/components/dashboard/nav.ts";
import { createPathFor } from "../src/walkthroughs/create-path.ts";
import { CONSOLE_STORY_DEFS as DEFS } from "../src/walkthroughs/story-defs.ts";

const locale = (l) =>
  JSON.parse(
    readFileSync(new URL(`../../../packages/figentra/i18n/locales/${l}.json`, import.meta.url)),
  );
const catalogs = { en: locale("en"), ar: locale("ar"), ru: locale("ru") };
const ROLES = ["owner", "admin", "branch_manager", "front_desk", "finance", "medical", "coach"];
const flags = readFileSync(
  new URL("../../../packages/academorix/api/src/flags.ts", import.meta.url),
  "utf8",
);
const bare = (h) => h.split(/[?#]/)[0];
const items = NAV.flatMap((e) => (e.kind === "link" ? [e] : e.items));
const hrefOf = (id) => items.find((i) => i.id === id)?.href;
const dests = NAV.flatMap((e) => (e.kind === "link" ? [e.href] : e.items.map((i) => i.href))).map(
  bare,
);

test("24 stories and 85 slides, ids unique", () => {
  assert.equal(DEFS.length, 24);
  assert.equal(
    DEFS.reduce((n, s) => n + s.slides.length, 0),
    85,
  );
  assert.equal(new Set(DEFS.map((s) => s.id)).size, DEFS.length);
});

test("every story is on a nav section, a known module and known roles", () => {
  const sections = new Set(NAV.map((e) => e.id));
  for (const s of DEFS) {
    assert.ok(sections.has(s.surface), `${s.id}: surface ${s.surface}`);
    assert.ok(s.version >= 1, s.id);
    assert.ok(s.slides.length >= 1 && s.slides.length <= 5, s.id);
    if (s.module) assert.match(flags, new RegExp(`\\b${s.module}:\\s*\\{`), `${s.id}: ${s.module}`);
    for (const r of s.audience) assert.ok(ROLES.includes(r), `${s.id}: ${r}`);
  }
});

test("every illustration is the story's own nav section (the snippet renders it)", () => {
  for (const s of DEFS)
    for (const slide of s.slides) assert.equal(slide.illustration, s.surface, s.id);
});

test("every key exists in en, ar and ru; ar and ru are translated", () => {
  for (const s of DEFS)
    for (const slide of s.slides)
      for (const key of [slide.title, slide.body, slide.cta?.label].filter(Boolean))
        for (const l of ["en", "ar", "ru"]) {
          assert.ok(catalogs[l][key], `${l}: ${key}`);
          if (l !== "en") assert.notEqual(catalogs[l][key], catalogs.en[key], `${l}: ${key}`);
        }
});

test("copy length: titles up to 40, bodies up to 140 characters (en)", () => {
  for (const s of DEFS)
    for (const slide of s.slides) {
      assert.ok(catalogs.en[slide.title].length <= 40, slide.title);
      assert.ok(catalogs.en[slide.body].length <= 140, slide.body);
    }
});

test("a call to action sits on the last slide and lands somewhere real", () => {
  for (const s of DEFS)
    s.slides.forEach((slide, i) => {
      if (!slide.cta) return;
      assert.equal(i, s.slides.length - 1, `${s.id}: CTA on slide ${i + 1}`);
      if (slide.cta.kind === "route") {
        const path = bare(slide.cta.href);
        assert.ok(
          path.startsWith("/settings") || dests.some((d) => path === d || path.startsWith(`${d}/`)),
          `${s.id}: ${slide.cta.href}`,
        );
      } else
        assert.ok(
          slide.cta.action === "openCommandCenter" || createPathFor(slide.cta.action, hrefOf),
        );
    });
});

test("create actions resolve to the list's /new route", () => {
  assert.equal(createPathFor("openCreate:athletes", hrefOf), "/people/athletes/new");
  assert.equal(createPathFor("openCreate:calendar", hrefOf), "/schedule/calendar/new");
  assert.equal(createPathFor("openCreate:nope", hrefOf), null);
});
