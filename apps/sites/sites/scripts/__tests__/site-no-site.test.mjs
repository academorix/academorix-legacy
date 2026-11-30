/**
 * The neutral not-found page (ACA-2261): a host with no published academy site (an unknown host or an
 * academy that has not published) gets a 404 in the visit's language with `lang` and `dir` set, a
 * main landmark and a link to Academorix, the same bytes for every such host.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  NO_SITE_LOCALES,
  noSiteHref,
  noSiteResponse,
  noSiteText,
} from "../../src/functions/no-site.function.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const shipped = JSON.parse(
  readFileSync(join(root, "src", "content", "src", "content", "no-site", "words.json"), "utf8"),
);

const visit = (url, init = {}) => noSiteResponse(new Request(url, init));
const page = async (url, init) => {
  const res = visit(url, init);
  return { res, html: await res.text() };
};
const between = (html, tag) => new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`).exec(html)?.[1];

test("an Arabic visit: lang ar, rtl, and Arabic title, body and link with no Latin letters", async () => {
  const { html } = await page("https://ace.academorix.online/ar/nope");
  assert.match(html, /^<!doctype html><html lang="ar" dir="rtl">/);
  const words = [
    between(html, "title"),
    between(html, "h1"),
    between(html, "p"),
    between(html, "a"),
  ];
  for (const w of words) {
    assert.ok(w, "every phrase is on the page");
    assert.match(w, /[؀-ۿ]/);
    assert.doesNotMatch(w, /[A-Za-z]/);
  }
  assert.equal(between(html, "h1"), shipped.noSiteTitle.ar);
  assert.match(html, /<a href="https:\/\/academorix\.com\/ar">/);
});

test("the language: the path's prefix, else the browser's, else English; rtl for ar, ur and fa", async () => {
  const lang = async (url, al) =>
    /<html lang="([^"]+)" dir="([^"]+)">/
      .exec((await page(url, al ? { headers: { "accept-language": al } } : {})).html)
      ?.slice(1)
      .join(" ");
  assert.equal(await lang("https://ace.academorix.online/en/nope"), "en ltr");
  assert.equal(await lang("https://ace.academorix.online/", "ru-RU,ru;q=0.9"), "ru ltr");
  assert.equal(await lang("https://ace.academorix.online/"), "en ltr");
  assert.equal(await lang("https://ace.academorix.online/ur"), "ur rtl");
  assert.equal(await lang("https://ace.academorix.online/", "fa-IR"), "fa rtl");
  assert.equal(await lang("https://ace.academorix.online/", "zh-CN"), "zh-Hans ltr");
  assert.equal(await lang("https://ace.academorix.online/", "zh-TW"), "en ltr");
  assert.equal(await lang("https://ace.academorix.online/", "sw-KE"), "en ltr");
  const ru = await page("https://ace.academorix.online/ru/nope");
  assert.equal(between(ru.html, "h1"), "Страница не найдена");
});

test("a 404, never cached or indexed, one main, one h1, a link to Academorix", async () => {
  const { res, html } = await page("https://ace.academorix.online/en/nope");
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.equal(res.headers.get("retry-after"), null);
  assert.equal(html.match(/<main>/g)?.length, 1);
  assert.equal(html.match(/<h1>/g)?.length, 1);
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /<meta name="color-scheme" content="light dark">/);
  assert.match(html, /<a href="https:\/\/academorix\.com\/">Go to Academorix<\/a>/);
  assert.match(html, /<span class="mark" lang="en">Academorix<\/span>/);
  assert.doesNotMatch(html, /<script|<link|<img|https?:\/\/(?!academorix\.com)/);
});

test("the page never names the host or the path: an unpublished academy and an unknown host match byte for byte", async () => {
  const ace = (await page("https://ace.academorix.online/ar/nope?x=1")).html;
  const unknown = (await page("https://unknown.example/ar/nope?x=1")).html;
  assert.equal(ace, unknown);
  for (const leak of ["ace.academorix", "academorix.online", "unknown.example", "nope", "x=1"])
    assert.ok(!ace.includes(leak), `no ${leak}`);
  const own = (await page("https://www.some-academy.example/en/programmes/u12")).html;
  assert.equal(own, (await page("https://other.example/en")).html);
});

test("a HEAD request gets the headers and no body", async () => {
  const res = visit("https://ace.academorix.online/", { method: "HEAD" });
  assert.equal(res.status, 404);
  assert.equal(res.body, null);
});

test("the shipped copy has the three no-site phrases in all fifteen languages, no academy and no address", () => {
  assert.equal(NO_SITE_LOCALES.length, 15);
  for (const k of ["noSiteTitle", "noSiteBody", "noSiteLink"])
    for (const l of NO_SITE_LOCALES) {
      const w = shipped[k][l];
      assert.ok(typeof w === "string" && w.trim(), `${k}.${l}`);
      assert.doesNotMatch(w, /https?:|www\.|\.com|\.online|<|>/, `${k}.${l}`);
    }
  assert.match(shipped.noSiteTitle.ru, /[Ѐ-ӿ]/);
  for (const l of NO_SITE_LOCALES) {
    const t = noSiteText(l);
    assert.equal(t.lang, l);
    assert.equal(t.title, shipped.noSiteTitle[l]);
  }
  assert.equal(noSiteText("xx").lang, "en");
});

test("the link: English at academorix.com's root, every other language under the landing's lowercase prefix", () => {
  assert.equal(noSiteHref("en"), "https://academorix.com/");
  assert.equal(noSiteHref("ar"), "https://academorix.com/ar");
  assert.equal(noSiteHref("zh-Hans"), "https://academorix.com/zh-hans");
  assert.equal(noSiteHref("pt-BR"), "https://academorix.com/pt-br");
  assert.equal(noSiteHref("xx"), "https://academorix.com/");
});

test("the Worker answers with the neutral page only inside its 404 branch, when the view misses too", () => {
  const entry = readFileSync(join(root, "src", "worker", "custom-worker.mjs"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  assert.match(entry, /import \{ noSiteResponse \} from "\.\.\/functions\/no-site\.function\.ts";/);
  const branch =
    /if \(res\.status === 404\) \{([\s\S]*?)\n {4}\} else if \(res\.status === 200/.exec(
      entry,
    )?.[1];
  assert.ok(branch, "the 404 branch is there");
  assert.match(
    branch,
    /res = drawn\?\.status === 404 \? noSiteResponse\(request\) : asNotFound\(res, drawn\);/,
  );
  const calls = entry.match(/noSiteResponse\(/g)?.length ?? 0;
  assert.equal(branch.match(/noSiteResponse\(/g)?.length, calls, "no call outside the 404 branch");
});
