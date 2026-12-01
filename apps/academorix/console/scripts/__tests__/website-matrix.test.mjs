#!/usr/bin/env node
/*
 * The page builder's coverage gate (sites revamp, test wave 15, "w15-sections"). The matrix is
 * `apps/academorix/journeys/src/__tests__/support/sites-revamp/matrix.ts`; this test fails when the matrix and the code
 * disagree, so a section kind, a page or a language cannot be added to (or dropped from) the
 * domain without the public renderer, the editor's form, the library card, a seeded example and a
 * matrix row following.
 *
 *   section kinds (the 26 of `SITE_V2_SECTION_KINDS`): (a) a renderer routed by
 *     apps/sites/renderer/src/components/site/sections/index.tsx, (b) an editor form in section-forms.tsx and a
 *     library card, (c) a row in the matrix, (d) a seeded example in the demo world.
 *   pages: every page the starter layouts make has a row.
 *   languages: the fifteen of `SITE_LOCALES`, each with a row, the editor's chooser, the public
 *     site's chooser and the same native name everywhere.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SITE_EMBED_KINDS,
  SITE_LOCALES,
  SITE_LOCALE_INFO,
  SITE_V2_SECTION_KINDS,
  STARTER_LAYOUTS,
  STARTER_WORD_NAMES,
  buildStarterDocument,
} from "../../../../../packages/academorix/domain/src/index.ts";
import {
  KINDS,
  LANGUAGES,
  PAGES,
} from "../../../journeys/src/__tests__/support/sites-revamp/matrix.ts";
import { LANGUAGES as EDITOR_LANGUAGES } from "../../src/components/website/languages.ts";

const ROOT = new URL("../../../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), "utf8");
const SECTIONS = "apps/sites/renderer/src/components/site/sections/";
const CONSOLE = "apps/academorix/console/src/components/website/";

const kinds = [...SITE_V2_SECTION_KINDS];

test("the domain lists 26 section kinds (the brief's list of 25 names 26: it counts one short)", () => {
  assert.equal(kinds.length, 26);
  assert.equal(new Set(kinds).size, kinds.length);
});

test("(c) the matrix has exactly one row per section kind, no more", () => {
  assert.deepEqual(
    KINDS.map((r) => r.kind).sort(),
    [...kinds].sort(),
    "matrix.ts and SITE_V2_SECTION_KINDS differ",
  );
  for (const r of KINDS) {
    assert.ok(r.source === "own" || r.source === "records", `${r.kind}: source`);
    assert.ok(r.field && r.landmark, `${r.kind}: the field the journey edits and where it shows`);
    if (r.source === "records") {
      assert.ok(r.records, `${r.kind}: a data driven kind names its record and endpoint`);
      assert.ok(r.empty, `${r.kind}: a data driven kind names its empty state`);
    }
  }
});

test("(a) every kind has a renderer, routed by sections/index.tsx", () => {
  const index = read(`${SECTIONS}index.tsx`);
  for (const k of kinds) {
    const row = KINDS.find((r) => r.kind === k);
    assert.ok(row, `${k}: no matrix row`);
    assert.ok(
      existsSync(new URL(`${SECTIONS}${row.renderer}`, ROOT)),
      `${k}: ${row.renderer} is missing`,
    );
    assert.ok(index.includes(`case "${k}":`), `${k}: sections/index.tsx does not route the kind`);
    assert.ok(
      index.includes(`from "./${row.renderer.replace(/\.tsx$/, "")}"`),
      `${k}: sections/index.tsx does not import ./${row.renderer}`,
    );
  }
  // And no renderer file the matrix does not know (blocks, fees-offers are helpers).
  // (openday-enhance.tsx is the open-day banner's client enhancement, drawn by openday.tsx.)
  const helpers = new Set(["index.tsx", "blocks.tsx", "fees-offers.tsx", "openday-enhance.tsx"]);
  const known = new Set(KINDS.map((r) => r.renderer));
  for (const f of readdirSync(new URL(SECTIONS, ROOT)))
    if (f.endsWith(".tsx") && !helpers.has(f))
      assert.ok(known.has(f), `${f}: a renderer no kind uses`);
});

test("(b) every kind has an editor form and a library card", () => {
  const forms = read(`${CONSOLE}section-forms.tsx`);
  const library = read(`${CONSOLE}section-library.tsx`);
  const kindFields = forms.slice(forms.indexOf("function KindFields"));
  for (const k of kinds) {
    assert.ok(kindFields.includes(`case "${k}":`), `${k}: KindFields has no form for the kind`);
    const row = KINDS.find((r) => r.kind === k);
    if (row.editor !== "inline")
      assert.ok(
        forms.includes(row.editor) || forms.includes(`<${row.editor}`),
        `${k}: the editor form ${row.editor} is not used by section-forms.tsx`,
      );
    const embed = SITE_EMBED_KINDS.includes(k);
    const offered =
      k === "form" ? library.includes('type: "form"') : embed || library.includes(`kind: "${k}"`);
    assert.ok(offered, `${k}: the section library does not offer the kind`);
    if (embed) assert.equal(row.library, "embed", `${k}: library group`);
  }
});

test("(d) every kind has a seeded example in the demo world", () => {
  for (const r of KINDS) {
    assert.ok(existsSync(new URL(r.seed, ROOT)), `${r.kind}: ${r.seed} is missing`);
    const text = read(r.seed);
    assert.ok(
      text.includes(`kind: "${r.kind}"`),
      `${r.kind}: ${r.seed} holds no section of the kind (add one to the demo academy)`,
    );
  }
});

test("pages: every page the starter layouts make has a matrix row", () => {
  const words = Object.fromEntries(STARTER_WORD_NAMES.map((w) => [w, { en: w }]));
  const input = {
    defaultLocale: "en",
    locales: ["en"],
    preset: "clean",
    mode: "light",
    headline: "Headline",
    eyebrow: { en: "Eyebrow" },
    branchRefs: ["scp_aaaaaa", "scp_bbbbbb", "scp_cccccc"],
    email: "hello@example.example",
    phone: "+971 4 555 0100",
    fees: true,
  };
  const made = new Set();
  for (const layout of STARTER_LAYOUTS)
    for (const p of buildStarterDocument(layout, words, input).pages) made.add(p.path);
  const rows = PAGES.map((p) => p.path);
  assert.deepEqual(
    [...made].sort(),
    [...rows].sort(),
    "matrix.ts PAGES and the starter layouts differ",
  );
  assert.ok(rows.includes("/"), "Home is a row");
  assert.equal(new Set(rows).size, rows.length);
});

test("languages: fifteen rows, the same codes, order, direction and native name as the domain", () => {
  assert.equal(SITE_LOCALES.length, 15);
  assert.deepEqual(
    LANGUAGES.map((l) => l.code),
    [...SITE_LOCALES],
  );
  for (const l of LANGUAGES) {
    assert.equal(SITE_LOCALE_INFO[l.code].dir, l.dir, `${l.code}: direction`);
    assert.equal(SITE_LOCALE_INFO[l.code].nativeName, l.chooser, `${l.code}: native name`);
  }
});

test("languages: the editor's chooser and the public site's chooser list all fifteen", () => {
  assert.deepEqual(
    EDITOR_LANGUAGES.map((l) => l.code),
    [...SITE_LOCALES],
  );
  const toolbar = read(`${CONSOLE}editor-toolbar.tsx`);
  assert.ok(
    /LanguageChooser|language-switch|LanguageSwitch/.test(toolbar),
    "the toolbar has a language chooser",
  );
  const locales = read("apps/sites/renderer/src/functions/locales.function.ts");
  for (const l of LANGUAGES)
    assert.ok(
      locales.includes(JSON.stringify(l.chooser)) || locales.includes(`"${l.chooser}"`),
      `${l.code}: apps/sites/renderer/src/functions/locales.function.ts does not carry ${l.chooser}`,
    );
  const frame = read("apps/sites/renderer/src/components/site/frame.tsx");
  assert.ok(frame.includes("ctx.languages.map"), "the public header lists the site's languages");
});
