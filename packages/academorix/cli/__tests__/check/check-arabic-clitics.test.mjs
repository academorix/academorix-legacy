#!/usr/bin/env node
/* ACA-3063: the Arabic clitics «بـ», «لـ», «كـ» join the Arabic word that follows; the tatweel form stays only
 * before Latin script (check-arabic-clitics.mjs, CTO rule 2 Dec 2026). node:test over planted strings, a planted
 * folder, and the repository's own pitch deck and Help Centre Arabic source, which must stay clean. */
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  cliticFindings,
  joinClitics,
  main,
  targetFiles,
} from "../../src/core/scripts/check/check-arabic-clitics.mjs";

test("a tatweel clitic before an Arabic word is joined to it", () => {
  assert.equal(joinClitics("إلا بـموافقة وليّ الأمر"), "إلا بموافقة وليّ الأمر");
  assert.equal(joinClitics("رسوم الفصل لـآدم المنصوري"), "رسوم الفصل لآدم المنصوري");
  assert.equal(joinClitics("كـعادته"), "كعادته");
  // One space (or a no-break space) between them goes too.
  assert.equal(joinClitics("فعّل المستوى بـ تفعيل المناطق"), "فعّل المستوى بتفعيل المناطق");
  assert.equal(joinClitics("بـ تفعيل"), "بتفعيل");
  // A leading «و» or «ف» stays with it.
  assert.equal(joinClitics("وبـحجز"), "وبحجز");
});

test("«لـ» before the article drops its alef", () => {
  assert.equal(joinClitics("مشمول لـالأكاديميات المؤسِّسة"), "مشمول للأكاديميات المؤسِّسة");
  assert.equal(joinClitics("لـ الأكاديمية"), "للأكاديمية");
  // Only for lam: «بـالجميع» keeps the article whole.
  assert.equal(joinClitics("بـالجميع"), "بالجميع");
});

test("markup between the clitic and its word stays in place", () => {
  assert.equal(joinClitics("يقوم الحجز بـ**حجز** وحدات"), "يقوم الحجز ب**حجز** وحدات");
  assert.equal(joinClitics("بـ **تفعيل المناطق**"), "ب**تفعيل المناطق**");
  assert.equal(joinClitics("لـ<strong>الأكاديميات</strong>"), "ل<strong>لأكاديميات</strong>");
  assert.equal(joinClitics("بـ`حجز`"), "ب`حجز`");
});

test("before Latin script, a digit, punctuation or the end, the tatweel form stays", () => {
  for (const s of [
    "اربطه بـ Stripe",
    "امسح لـ QR",
    "بـStripe",
    "بـ 3 أيام",
    "بـ**Stripe**",
    "يبدأ سجل الحضور بـ",
    "بـ «حجز»",
    "بـ: حجز",
  ]) {
    assert.deepEqual(cliticFindings(s), [], s);
    assert.equal(joinClitics(s), s);
  }
});

test("a tatweel inside a word or after another letter is not a clitic", () => {
  for (const s of ["قلبـالأمر", "مـرحبا", "ـبـحجز", "كتب بحجز"]) {
    assert.deepEqual(cliticFindings(s), [], s);
  }
});

test("each finding names its line, column, the text found and what it should read", () => {
  const text = "سطر أول\nمشمول لـالأكاديميات و بـ **حجز**";
  assert.deepEqual(cliticFindings(text), [
    { line: 2, column: 7, found: "لـالأكاديميات", fix: "للأكاديميات" },
    { line: 2, column: 23, found: "بـ **حجز", fix: "ب**حجز" },
  ]);
});

test("a named folder is read and a finding fails the run", () => {
  const dir = mkdtempSync(join(tmpdir(), "arabic-clitics-"));
  mkdirSync(join(dir, "ar"));
  writeFileSync(join(dir, "ar", "index.html"), "<p>مشمول لـالأكاديميات المؤسِّسة</p>\n");
  writeFileSync(join(dir, "ar", "ok.html"), "<p>اربطه بـ Stripe</p>\n");
  assert.equal(targetFiles([dir]).length, 2);
  const error = console.error;
  const lines = [];
  console.error = (line) => lines.push(line);
  try {
    assert.equal(main([dir], dir), 1);
  } finally {
    console.error = error;
  }
  assert.match(lines[0], /ar\/index\.html:1:10 {2}«لـالأكاديميات» → «للأكاديميات»/);
  writeFileSync(join(dir, "ar", "index.html"), "<p>مشمول للأكاديميات المؤسِّسة</p>\n");
  const log = console.log;
  console.log = () => {};
  try {
    assert.equal(main([dir], dir), 0);
  } finally {
    console.log = log;
  }
});

test("the pitch deck and the Help Centre Arabic source are clean", () => {
  const files = targetFiles([]);
  assert.ok(files.some((f) => f.endsWith("apps/academorix/pitch/public/ar/index.html")));
  assert.ok(files.some((f) => f.endsWith(".ar.mdx")));
  const error = console.error;
  const lines = [];
  console.error = (line) => lines.push(line);
  const log = console.log;
  console.log = () => {};
  try {
    assert.equal(main([]), 0, lines.join("\n"));
  } finally {
    console.error = error;
    console.log = log;
  }
});
