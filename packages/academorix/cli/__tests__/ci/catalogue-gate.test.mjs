#!/usr/bin/env node
// Academorix file contract:
// Purpose: tests for the catalogue gate of the Window B merge, packages/academorix/cli/src/core/scripts/ci/catalogue-gate.script.mjs (ACA-2958).
// Boundary: node:test; pure calls on in-memory trees, nothing read from or written to the repository.
// Runtime: Node 24 (`pnpm academorix test ci`).
// Governing contract: the wb-integrate brief's BLOCKING CATALOGUE GATE.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  FAMILIES,
  catalogueLike,
  compare,
  localeOfFile,
  measureFile,
  measureTree,
  parsePo,
} from "../../src/core/scripts/ci/catalogue-gate.script.mjs";

const family = (id) => FAMILIES.find((f) => f.id === id);

/** An in-memory tree: `{ path: text }`. */
const tree = (files) => ({ files: Object.keys(files), read: (p) => files[p] });

test("a flat catalogue is counted per locale and first key segment", () => {
  const rows = measureFile(
    family("i18n"),
    "de.json",
    JSON.stringify({ "a.x": "1", "a.y": "", "b.z": "3" }),
  );
  assert.deepEqual(
    [...rows.values()].map((r) => [r.locale, r.namespace, r.entries, [...r.keys].sort()]),
    [
      ["de", "a", 1, ["a.x", "a.y"]],
      ["de", "b", 1, ["b.z"]],
    ],
  );
  const sub = measureFile(
    family("i18n"),
    "en/oversight.json",
    JSON.stringify({ "oversight.t": "T" }),
  );
  assert.equal([...sub.values()][0].locale, "en");
});

test("the locale of a file comes from its folder or its name", () => {
  assert.equal(localeOfFile("pt-br.json"), "pt-br");
  assert.equal(localeOfFile("en.default.schema.json"), "en");
  assert.equal(localeOfFile("academorix-widgets-de_DE.po"), "de_DE");
  assert.equal(localeOfFile("academorix-widgets.pot"), "template");
  assert.equal(localeOfFile("oversight-coverage.json"), "*");
});

test("a by-locale file and a pointer read the locale from the key path", () => {
  const words = measureFile(
    family("sites-outage"),
    "words.json",
    JSON.stringify({ note: "n", title: { en: "Down", ar: "" } }),
  );
  const en = [...words.values()].find((r) => r.locale === "en");
  assert.deepEqual([en.namespace, en.entries, [...en.keys]], ["title", 1, ["title"]]);
  const app = measureFile(
    family("mobile-native"),
    "app.json",
    JSON.stringify({ expo: { name: "x", locales: { ar: { ios: { A: "a" } } } } }),
  );
  assert.deepEqual(
    [...app.values()].map((r) => [r.locale, r.namespace, [...r.keys]]),
    [["ar", "ios", ["ios.A"]]],
  );
});

test("a .po file counts translated entries and keeps msgctxt in the key", () => {
  const po =
    'msgid ""\nmsgstr "Header"\n\nmsgctxt "btn"\nmsgid "Book"\nmsgstr "Buchen"\n\nmsgid "Close"\nmsgstr ""\n';
  assert.deepEqual(parsePo(po), [
    { key: "btn\u0004Book", translated: true },
    { key: "Close", translated: false },
  ]);
});

test("the gate fails on a lost key or a lower count, and a key-map move counts at its new name", () => {
  const base = measureTree(
    tree({
      "packages/figentra/i18n/assets/lang/en.json": JSON.stringify({ "a.x": "1", "a.y": "2" }),
    }),
  );
  const same = measureTree(
    tree({
      "packages/figentra/i18n/assets/lang/en.json": JSON.stringify({
        "a.x": "1",
        "a.y": "2",
        "a.z": "3",
      }),
    }),
  );
  assert.equal(compare(base, same).verdict, "PASS");
  const lost = measureTree(
    tree({ "packages/figentra/i18n/assets/lang/en.json": JSON.stringify({ "a.x": "1" }) }),
  );
  const r = compare(base, lost);
  assert.equal(r.verdict, "FAIL");
  assert.deepEqual(r.rows[0].missingSample, ["a.y"]);
  const moved = measureTree(
    tree({
      "packages/figentra/i18n/assets/lang/en.json": JSON.stringify({ "a.x": "1", "a.w": "2" }),
    }),
  );
  assert.equal(compare(base, moved, { keyMap: { i18n: { "a.y": "a.w" } } }).verdict, "PASS");
});

test("a catalogue-like file no family covers fails the gate; tool files and package roots do not", () => {
  assert.equal(catalogueLike("apps/x/src/locales/de.json"), true);
  assert.equal(catalogueLike("apps/x/lang/ar/common.json"), true);
  assert.equal(catalogueLike("packages/figentra/i18n/tsconfig.json"), false);
  assert.equal(catalogueLike("apps/x/src/locales/__tests__/de.json"), false);
  const t = measureTree(
    tree({
      "apps/x/src/locales/de.json": "{}",
      "packages/figentra/i18n/package.json": "{}",
      "packages/figentra/i18n/legal-detector.json": "{}",
    }),
  );
  assert.deepEqual(t.uncovered, ["apps/x/src/locales/de.json"]);
  assert.equal(compare(measureTree(tree({})), t).verdict, "FAIL");
});
