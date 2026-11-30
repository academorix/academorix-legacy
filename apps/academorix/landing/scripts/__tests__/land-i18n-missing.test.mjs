/**
 * The translation delta tool (`land-i18n-missing.mjs`): chunking, stable ids, what counts as
 * missing, and the check of returned chunks, which must agree with the assembler's skip rules.
 * Pure functions only (no TypeScript content is loaded).
 * Run: `node --test scripts/__tests__/land-i18n-missing.test.mjs`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { assemble } from "../land-i18n-assemble.mjs";
import {
  CHUNK_SIZE,
  buildMaster,
  checkChunks,
  chunk,
  chunkName,
  collectDisplayWords,
  findMissing,
  loadDisplayWords,
  resolveLangs,
  stringId,
  translationProblem,
} from "../land-i18n-missing.mjs";

test("chunks hold at most 150 strings and keep the order", () => {
  const list = Array.from({ length: 301 }, (_, i) => i);
  const parts = chunk(list);
  assert.equal(CHUNK_SIZE, 150);
  assert.deepEqual(
    parts.map((p) => p.length),
    [150, 150, 1],
  );
  assert.deepEqual(parts.flat(), list);
  assert.deepEqual(chunk([]), []);
  assert.equal(chunkName(1), "chunk-01.json");
  assert.equal(chunkName(100), "chunk-100.json");
});

test("ids are stable, one per distinct English text", () => {
  assert.equal(stringId("Book a demo"), stringId("Book a demo"));
  assert.notEqual(stringId("Book a demo"), stringId("Book a Demo"));
  const { master, idOf } = buildMaster([
    { en: "A", ctx: "x" },
    { en: "B", ctx: "y" },
    { en: "A", ctx: "z" },
  ]);
  assert.equal(Object.keys(master).length, 2);
  assert.equal(master[idOf.get("B")], "B");
});

test("a string is missing when absent or when its entry would be skipped", () => {
  const entries = [
    { en: "Hello", ctx: "a" },
    { en: "Pay {{price:plan.pro.month}} a month", ctx: "b" },
    { en: "Save 20%", ctx: "c" },
    { en: "New text", ctx: "d" },
  ];
  const strings = {
    Hello: "Hallo",
    "Pay {{price:plan.pro.month}} a month": "Zahle 29 AED im Monat",
    "Save 20%": "Spare 20%",
    "Gone from the site": "Weg",
  };
  const r = findMissing(entries, strings);
  assert.deepEqual(
    r.missing.map((e) => e.en),
    ["Pay {{price:plan.pro.month}} a month", "New text"],
  );
  assert.deepEqual(r.invalid, [
    { en: "Pay {{price:plan.pro.month}} a month", reason: "placeholders" },
  ]);
  assert.deepEqual(r.present, { Hello: "Hallo", "Save 20%": "Spare 20%" });
});

test("translations keep tokens, tags, links, numbers and Latin digits", () => {
  const price = "From {{price:plan.pro.month}} / {{currency}}";
  assert.equal(translationProblem(price, "Ab {{price:plan.pro.month}} / {{currency}}"), null);
  assert.equal(translationProblem(price, "Ab {{price:plan.pro.month}}"), "placeholders");
  assert.equal(translationProblem("Hi {name}", "Hallo {Name}"), "placeholders");
  assert.equal(
    translationProblem("Use {{amount:addon.x}}", "Nutze {{price:addon.x}}"),
    "placeholders",
  );
  assert.equal(translationProblem("Read <b>this</b>", "Lies <b>das</b>"), null);
  assert.equal(translationProblem("Read <b>this</b>", "Lies das"), "tags");
  assert.equal(translationProblem("See https://a.com/x", "Siehe https://a.com/y"), "links");
  assert.equal(translationProblem("Mail hi@a.com", "Mail hi@a.com"), null);
  assert.equal(translationProblem("Save 20% today", "Spare 30% heute"), "numbers");
  assert.equal(translationProblem("Save 20% today", "وفر ٢٠% اليوم 20"), "digits");
  assert.equal(translationProblem("Hello", "   "), "empty");
  assert.equal(translationProblem("Hello", undefined), "empty");
});

test("check: every requested id once, nothing else, each passing the rules", () => {
  const master = { s1: "One", s2: "Two {x}", s3: "Three", s9: "Other" };
  const todo = { s1: "One", s2: "Two {x}", s3: "Three" };
  const good = [{ name: "chunk-01.json", value: { s1: "Eins", s2: "Zwei {x}", s3: "Drei" } }];
  assert.deepEqual(checkChunks(todo, good, master), { ok: true, translated: 3, problems: [] });

  const bad = [
    { name: "chunk-01.json", value: { s1: "Eins", s2: "Zwei", s9: "Andere" } },
    { name: "chunk-02.json", value: { s1: "Eins again", s0: "?" } },
  ];
  const r = checkChunks(todo, bad, master);
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems.map((p) => `${p.id}:${p.kind}`).sort(), [
    "s0:unknown-id",
    "s1:duplicate",
    "s2:placeholders",
    "s3:missing",
    "s9:not-requested",
  ]);
  assert.equal(r.translated, 0);

  const shape = checkChunks(todo, [{ name: "chunk-01.json", value: [{ en: "One" }] }], master);
  assert.equal(shape.problems[0].kind, "shape");
});

test("check: ids named like Object.prototype members are unknown, not requested", () => {
  const master = { s1: "One" };
  const todo = { s1: "One" };
  const value = JSON.parse('{"s1":"Eins","constructor":"x","toString":"y","__proto__":"z"}');
  const r = checkChunks(todo, [{ name: "chunk-01.json", value }], master);
  assert.deepEqual(r.problems.map((p) => `${p.id}:${p.kind}`).sort(), [
    "__proto__:unknown-id",
    "constructor:unknown-id",
    "toString:unknown-id",
  ]);
  assert.equal(r.ok, false);
});

test("what the check passes, the assembler keeps", () => {
  const master = { s1: "Pay {{price:a.b}} now", s2: "Call us" };
  const out = { s1: "Zahle {{price:a.b}} jetzt", s2: "Ruf uns an" };
  const todo = master;
  assert.equal(checkChunks(todo, [{ name: "chunk-01.json", value: out }], master).ok, true);
  const { dictionary, skipped } = assemble(master, [out]);
  assert.deepEqual(skipped, []);
  assert.deepEqual(dictionary.strings, {
    "Pay {{price:a.b}} now": "Zahle {{price:a.b}} jetzt",
    "Call us": "Ruf uns an",
  });
});

test("--lang takes codes, run folders or all", () => {
  assert.equal(resolveLangs("all").length, 12);
  assert.equal(resolveLangs(undefined).length, 12);
  assert.deepEqual(resolveLangs("hi,zh-hans,pt-BR"), ["hi", "zh-Hans", "pt-BR"]);
  assert.throws(() => resolveLangs("xx"), /unknown language/);
});

test("display-word allow-list: a listed lowercase word is exported, an unlisted one is not", () => {
  const allow = new Set(["net"]);
  const technical = (key) => key === "status";
  const doc = {
    run: { netWord: "net", peopleWord: "people", status: "net", sport: "football" },
    rows: [{ label: "net" }, { label: "Net" }],
    titleMark: "net",
  };
  assert.deepEqual(collectDisplayWords(doc, allow, technical), [
    { text: "net", path: "run.netWord" },
    { text: "net", path: "rows[0].label" },
  ]);
  assert.deepEqual(collectDisplayWords(doc, new Set(), technical), []);
});

test("the committed allow-list is reviewed: every entry has a reason and the words are there", () => {
  const allow = loadDisplayWords();
  assert.ok(allow.has("net") && allow.has("people"));
  assert.ok(!allow.has("football"));
});
