/**
 * The outage page and the words purge (wave 3h): a page the app can not draw is a 503 with words
 * from the catalogue's last good copy or the minimal copy shipped in the build; a words purge
 * expires every host's answer.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  isPageRequest,
  outageLocale,
  outageResponse,
  outageText,
  rememberOutageWords,
} from "../../src/functions/outage.function.ts";
import { hostsFrom, wantsWords, WORDS_TAG } from "../../src/functions/revalidate.function.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const shipped = JSON.parse(
  readFileSync(join(root, "src", "content", "src", "content", "outage", "words.json"), "utf8"),
);

test("the language of an outage page: the path's prefix, else the browser's, else English", () => {
  assert.equal(outageLocale("/ar/programmes", null), "ar");
  assert.equal(outageLocale("/ru", "en-US"), "ru");
  assert.equal(outageLocale("/", "ru-RU,ru;q=0.9"), "ru");
  assert.equal(outageLocale("/", "fr-FR"), "fr");
  assert.equal(outageLocale("/hi/programmes", null), "hi");
  assert.equal(outageLocale("/zh-Hans", null), "zh-Hans");
  assert.equal(outageLocale("/", "zh-CN,zh;q=0.9"), "zh-Hans");
  assert.equal(outageLocale("/", "pt-PT"), "pt-BR");
  assert.equal(outageLocale("/", "tl"), "fil");
  assert.equal(outageLocale("/", "fil-PH"), "fil");
  assert.equal(outageLocale("/", "zh-TW"), "en");
  assert.equal(outageLocale("/", "sw-KE"), "en");
  assert.equal(outageLocale("/", null), "en");
});

test("the shipped copy has the three phrases in all three languages, no English in ar or ru", () => {
  for (const k of ["title", "body", "retry"])
    for (const l of ["en", "ar", "ru"]) assert.ok(shipped[k][l], `${k}.${l}`);
  assert.match(shipped.title.ar, /[؀-ۿ]/);
  assert.match(shipped.title.ru, /[Ѐ-ӿ]/);
  assert.doesNotMatch(
    JSON.stringify([shipped.title.ar, shipped.body.ar, shipped.retry.ar]),
    /[A-Za-z]/,
  );
});

test("the shipped copy speaks all fifteen languages, each in its own script, with no English in the non-Latin ones", () => {
  const script = {
    ar: /[\u0600-\u06FF]/,
    ur: /[\u0600-\u06FF]/,
    fa: /[\u0600-\u06FF]/,
    hi: /[\u0900-\u097F]/,
    bn: /[\u0980-\u09FF]/,
    ml: /[\u0D00-\u0D7F]/,
    ru: /[\u0400-\u04FF]/,
    "zh-Hans": /[\u4E00-\u9FFF]/,
  };
  const codes = [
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
  ];
  for (const k of ["title", "body", "retry"]) {
    assert.deepEqual(Object.keys(shipped[k]), codes, k);
    for (const l of codes) assert.ok(shipped[k][l]?.trim(), `${k}.${l}`);
    for (const [l, re] of Object.entries(script)) {
      assert.match(shipped[k][l], re, `${k}.${l}`);
      assert.doesNotMatch(shipped[k][l], /[A-Za-z]/, `${k}.${l} has no English`);
    }
  }
  // a cold cache answers a language of the fifteen in itself, and a right-to-left one with dir=rtl
  assert.equal(outageText("hi").lang, "hi");
  assert.equal(outageText("ur").title, shipped.title.ur);
});

test("a cold cache answers with the shipped words; a held catalogue's words replace them", async () => {
  globalThis.__sitesOutageWords = undefined;
  assert.equal(outageText("en").title, shipped.title.en);
  rememberOutageWords({
    en: { "frame.outageTitle": "T", "frame.outageBody": "B", "frame.outageRetry": "R" },
    ar: { "frame.outageTitle": "x" },
  });
  assert.deepEqual(outageText("en"), { lang: "en", title: "T", body: "B", retry: "R" });
  // Every language of the fifteen has shipped copy: a language the held catalogue lacks keeps it (in itself).
  assert.equal(outageText("hi").lang, "hi");
  assert.equal(outageText("hi").title, shipped.title.hi);
  // An incomplete language keeps the shipped copy rather than a half page.
  assert.equal(outageText("ar").title, shipped.title.ar);
  globalThis.__sitesOutageWords = undefined;
});

test("the outage answer is a 503, never cached or indexed, with its own style and no script", async () => {
  const res = outageResponse(new Request("https://elite.sites.example/ar/fees?x=1"));
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(res.headers.get("Retry-After"), "60");
  assert.match(res.headers.get("X-Robots-Tag") ?? "", /noindex/);
  const html = await res.text();
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /href="\/ar\/fees\?x=1"/);
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /prefers-color-scheme:dark/);
  const head = outageResponse(new Request("https://elite.sites.example/", { method: "HEAD" }));
  assert.equal(head.status, 503);
  assert.equal(await head.text(), "");
});

test("only a page a person asked for gets the outage page", () => {
  const r = (p, m = "GET") => new Request(`https://x.example${p}`, { method: m });
  assert.equal(isPageRequest(r("/programmes")), true);
  assert.equal(isPageRequest(r("/", "POST")), false);
  assert.equal(isPageRequest(r("/v3/site.css")), false);
  assert.equal(isPageRequest(r("/api/revalidate")), false);
  assert.equal(isPageRequest(r("/_next/data/x")), false);
});

test("a words purge names no host and expires every host's answer; a host purge is as before", () => {
  assert.equal(WORDS_TAG, "sites-words");
  assert.equal(wantsWords({ words: true }), true);
  assert.equal(wantsWords({ words: "yes" }), false);
  assert.deepEqual(hostsFrom({ words: true }), []);
  assert.deepEqual(hostsFrom({ words: true, hosts: ["a.sites.example"] }), ["a.sites.example"]);
  assert.equal(hostsFrom({}), null);
  assert.equal(hostsFrom({ hosts: [] }), null);
  const src = readFileSync(join(root, "src", "functions", "site.function.ts"), "utf8");
  assert.match(src, /tags: \[siteTag\(host\), WORDS_TAG\]/);
  const route = readFileSync(
    join(root, "src", "src", "app", "api", "revalidate", "route.ts"),
    "utf8",
  );
  assert.match(route, /revalidateTag\(WORDS_TAG/);
});

test("the Worker entry turns an app failure on a page into the outage page", () => {
  const src = readFileSync(join(root, "src", "worker", "custom-worker.mjs"), "utf8");
  assert.match(src, /res\.status >= 500 && isPageRequest\(request\)/);
  assert.match(src, /outageResponse\(request\)/);
});
