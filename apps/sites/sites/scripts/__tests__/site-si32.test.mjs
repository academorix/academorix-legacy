/**
 * The lead's round SI32 to SI38 on the academy sites (18 Nov 2026): the consent ids a form posts,
 * the per-host words fallback, the outage page's link, the code field's digits, the safe fragment.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { codeDigits } from "../../src/functions/code-digits.function.ts";
import {
  forgetKeptWords,
  keptWordsFor,
  wordsForHost,
} from "../../src/functions/last-good-words.function.ts";
import { retryHref } from "../../src/functions/outage.function.ts";
import { safeHash } from "../../src/functions/safe-hash.function.ts";
import { apiRequestHeaders } from "../../src/functions/site-image.function.ts";
import { tickedOf } from "../../src/components/site/booking-forms/ticked.ts";

test("SI32: the ticked ids come from the post, never from a number", () => {
  const fd = new FormData();
  fd.append("ticks", "0");
  assert.deepEqual(tickedOf(fd), []);
  fd.append("consent", "guardian");
  fd.append("consent", "terms");
  fd.append("consent", "terms");
  fd.append("consent", "Bad Id!");
  assert.deepEqual(tickedOf(fd), ["guardian", "terms"]);
});

const complete = (tag) => ({
  words: { en: { "frame.outageRetry": tag } },
  terms: {},
  policies: {},
});

test("SI33: an answer without words never draws another host's words", () => {
  forgetKeptWords();
  const a = complete("A");
  assert.equal(wordsForHost("a.example", a), a);
  assert.equal(keptWordsFor("a.example"), a);
  // The second host has no good copy of its own: an outage (null), not the first host's words.
  assert.equal(wordsForHost("b.example", null), null);
  assert.equal(wordsForHost("b.example", { words: {} }), null);
  assert.equal(keptWordsFor("b.example"), null);
  // The first host still gets its own last good copy when an answer comes without words.
  assert.equal(wordsForHost("a.example", undefined), a);
  // Each host keeps its own.
  const b = complete("B");
  assert.equal(wordsForHost("b.example", b), b);
  assert.equal(wordsForHost("a.example", null), a);
});

test("SI34: the outage page's Try again never starts with two slashes", () => {
  assert.equal(
    retryHref(new URL("https://club.example//evil.example/x?y=1")),
    "/evil.example/x?y=1",
  );
  assert.equal(retryHref(new URL("https://club.example///evil.example")), "/evil.example");
  assert.equal(retryHref(new URL("https://club.example/fixtures?team=u10")), "/fixtures?team=u10");
  assert.equal(retryHref(new URL("https://club.example/")), "/");
});

test("SI35: Arabic-Indic, Persian and full-width digits are taken as digits", () => {
  assert.equal(codeDigits("١٢٣٤٥٦"), "123456");
  assert.equal(codeDigits("۱۲۳۴۵۶"), "123456");
  assert.equal(codeDigits("１２３４５６"), "123456");
  assert.equal(codeDigits("12 34-56789"), "123456");
  assert.equal(codeDigits("١٢٣-abc٤"), "1234");
});

test("SI37: the news calls send the address with the edge proof, or neither", () => {
  assert.deepEqual(apiRequestHeaders("203.0.113.9", "proof"), {
    "X-Forwarded-For": "203.0.113.9",
    "X-Academorix-Edge-Proof": "proof",
  });
  assert.deepEqual(apiRequestHeaders("203.0.113.9", undefined), {});
});

test("SI38: a malformed fragment names nothing instead of throwing", () => {
  assert.equal(safeHash("#photo-3"), "photo-3");
  assert.equal(safeHash("#%E0%A4%A"), "");
  assert.equal(safeHash("#caf%C3%A9"), "café");
});
