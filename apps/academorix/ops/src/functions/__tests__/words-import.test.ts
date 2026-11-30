import assert from "node:assert/strict";
import { test } from "node:test";

import {
  languageOfHeader,
  parseCsv,
  planImport,
  readWordsFile,
  WORDS_FILE_ROWS_MAX,
} from "../words-import.function.ts";

test("csv: quoted cells hold commas, doubled quotes and line breaks; a BOM and CRLF are fine", () => {
  const rows = parseCsv('﻿key,en\r\na.b,"Hello, ""you""\nthere"\r\nc.d,Plain');
  assert.deepEqual(rows, [
    ["key", "en"],
    ["a.b", 'Hello, "you"\nthere'],
    ["c.d", "Plain"],
  ]);
});

test("a header names a language as draft_<code> or <code>; live_ and kind name none", () => {
  assert.equal(languageOfHeader("draft_hi"), "hi");
  assert.equal(languageOfHeader("zh-Hans"), "zh-Hans");
  assert.equal(languageOfHeader("draft_pt-BR"), "pt-BR");
  assert.equal(languageOfHeader("live_hi"), null);
  assert.equal(languageOfHeader("kind"), null);
  assert.equal(languageOfHeader("key"), null);
});

test("a file with a key column and language columns is read; empty cells leave a language alone", () => {
  const r = readWordsFile("key,kind,live_hi,draft_hi,draft_ur\na.b,button,old,नया,\nc.d,label,,,");
  assert.ok(r.ok);
  assert.deepEqual(r.languages, ["hi", "ur"]);
  assert.deepEqual(r.rows, [{ line: 2, key: "a.b", text: { hi: "नया" } }]);
});

test("draft_<code> wins over a plain <code> column of the same language", () => {
  const r = readWordsFile("key,hi,draft_hi\na.b,plain,draft");
  assert.ok(r.ok);
  assert.equal(r.rows[0]?.text.hi, "draft");
});

test("a row with no key or a key twice is reported and skipped", () => {
  const r = readWordsFile("key,fr\n,Bonjour\na.b,Salut\na.b,Coucou");
  assert.ok(r.ok);
  assert.deepEqual(
    r.rows.map((x) => x.key),
    ["a.b"],
  );
  assert.deepEqual(r.problems, [
    { line: 2, problem: "key_missing" },
    { line: 4, problem: "key_repeated" },
  ]);
});

test("files that cannot be words files say why", () => {
  assert.deepEqual(readWordsFile("  \n"), { ok: false, problem: "empty" });
  assert.deepEqual(readWordsFile("name,fr\na,b"), { ok: false, problem: "no_key_column" });
  assert.deepEqual(readWordsFile("key,kind\na,b"), { ok: false, problem: "no_language_column" });
  const big = `key,fr\n${"a.b,x\n".repeat(WORDS_FILE_ROWS_MAX + 1)}`;
  assert.deepEqual(readWordsFile(big), { ok: false, problem: "too_large" });
});

test("a plan keeps only the languages that differ from the draft and names unknown keys", () => {
  const current = new Map([
    ["a.b", { en: "Book", hi: "बुक" }],
    ["c.d", { en: "Join", hi: "" }],
  ]);
  const plan = planImport(
    [
      { line: 2, key: "a.b", text: { en: "Book", hi: "बुक करें" } },
      { line: 3, key: "c.d", text: { en: "Join" } },
      { line: 4, key: "x.y", text: { hi: "?" } },
    ],
    current,
  );
  assert.deepEqual(plan.change, [{ key: "a.b", text: { hi: "बुक करें" } }]);
  assert.equal(plan.same, 1);
  assert.equal(plan.change.length, 1);
  assert.deepEqual(plan.unknown, ["x.y"]);
});
