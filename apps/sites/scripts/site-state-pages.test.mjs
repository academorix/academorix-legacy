/**
 * Full-page states carry a brand illustration (docs/standards/ui.md, owner 28 Nov 2026): the Worker's
 * own pages (outage, unknown host) draw the brand set's markup from outage/art.json, decorative,
 * mirrored in right-to-left pages, in the set's light and dark colours; a host no academy answers to
 * gets "We couldn't find that academy" instead of Next's bare 404; the classic stylesheet carries the
 * same colours as the set.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { outageResponse } from "../lib/outage.ts";
import { statePageHtml } from "../lib/state-page.ts";
import {
  consoleSignIn,
  isAcademyLocale,
  unknownHostResponse,
  unknownHostText,
} from "../lib/unknown-host.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => readFileSync(join(root, ...p), "utf8");
const art = JSON.parse(read("outage", "art.json"));
const words = JSON.parse(read("outage", "words.json"));
const catalogue = (l) =>
  JSON.parse(read("..", "..", "packages", "figentra", "i18n", "locales", `${l}.json`));

test("every Worker state page draws its brand drawing first, decorative and mirrored in RTL", () => {
  const ltr = statePageHtml({
    lang: "en",
    dir: "ltr",
    art: "academy",
    title: "T <b>",
    body: "B & c",
    actions: [
      { href: "/a?x=1&y=2", label: "One" },
      { href: "/b", label: "Two" },
    ],
  });
  assert.ok(ltr.includes(`<span class="art" aria-hidden="true">${art.art.academy.ltr}</span><h1>`));
  assert.match(ltr, /<h1>T &#60;b&#62;<\/h1><p>B &#38; c<\/p>/);
  assert.match(ltr, /<a href="\/a\?x=1&#38;y=2">One<\/a><a class="quiet" href="\/b">Two<\/a>/);
  assert.match(ltr, /\.art\{[^}]*pointer-events:none/);
  assert.doesNotMatch(ltr, /<script/i);
  const rtl = statePageHtml({
    lang: "ar",
    dir: "rtl",
    art: "error",
    title: "t",
    body: "b",
    actions: [],
  });
  assert.ok(rtl.includes(art.art.error.rtl));
  assert.ok(!rtl.includes(art.art.error.ltr));
});

test("the drawings are the set's markup on its variables, with the set's colours for light and dark", () => {
  for (const name of ["academy", "error"])
    for (const dir of ["ltr", "rtl"]) {
      const svg = art.art[name][dir];
      assert.match(svg, /^<svg [^>]*aria-hidden="true"/, `${name} ${dir}`);
      assert.match(svg, /var\(--illustration-primary\)/, `${name} ${dir}`);
      assert.doesNotMatch(
        svg,
        /#[0-9a-f]{3,6}\b/i,
        `${name} ${dir} paints only with the variables`,
      );
    }
  const html = statePageHtml({
    lang: "en",
    dir: "ltr",
    art: "error",
    title: "t",
    body: "b",
    actions: [],
  });
  for (const [tone, value] of Object.entries(art.tokens.light))
    assert.ok(html.includes(`--illustration-${tone}:${value}`), `light ${tone}`);
  const dark = html.slice(html.indexOf("prefers-color-scheme:dark"));
  for (const [tone, value] of Object.entries(art.tokens.dark))
    assert.ok(dark.includes(`--illustration-${tone}:${value}`), `dark ${tone}`);
});

test("the outage page carries the error drawing, mirrored in a right-to-left language", async () => {
  const ar = await outageResponse(new Request("https://elite.sites.example/ar/fees")).text();
  assert.ok(ar.includes(art.art.error.rtl));
  const en = await outageResponse(new Request("https://elite.sites.example/fees")).text();
  assert.ok(en.includes(art.art.error.ltr));
});

test("a host no academy answers to: a 404 with the academy drawing, the console's words, never cached", async () => {
  const res = unknownHostResponse(
    new Request("https://nobody.academorix.site/ar/programmes"),
    "production",
  );
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.match(res.headers.get("X-Robots-Tag") ?? "", /noindex/);
  const html = await res.text();
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.ok(html.includes(art.art.academy.rtl));
  assert.ok(html.includes(words.academyTitle.ar));
  assert.ok(html.includes(words.academyBody.ar.replace("{host}", "nobody.academorix.site")));
  assert.match(html, /<a href="https:\/\/academorix\.com\/">/);
  assert.match(html, /<a class="quiet" href="https:\/\/console\.academorix\.com\/sign-in">/);
  const staging = await unknownHostResponse(
    new Request("https://nobody.academorix.online/"),
    "staging",
  ).text();
  assert.match(staging, /href="https:\/\/academorix\.online\/"/);
  assert.equal(consoleSignIn("staging"), "https://staging.console.academorix.com/sign-in");
  const head = unknownHostResponse(
    new Request("https://x.example/", { method: "HEAD" }),
    "staging",
  );
  assert.equal(await head.text(), "");
  // The host is the visitor's own address, escaped like every word.
  const odd = await unknownHostResponse(new Request("https://a-b.example/"), null).text();
  assert.match(odd, /a-b\.example/);
});

test("the unknown-host words are the console's sentences, in every language the catalogue has them", () => {
  const keys = {
    academyTitle: "notFoundTitle",
    academyBody: "notFoundBody",
    academySignIn: "notFoundSignIn",
    academyHome: "notFoundHome",
  };
  const codes = Object.keys(words.title);
  for (const l of codes) {
    const cat = catalogue(l);
    for (const [k, src] of Object.entries(keys))
      assert.equal(words[k][l], cat[`console.configGate.${src}`], `${k}.${l}`);
  }
  assert.ok(Object.keys(words.academyTitle).length >= 3);
  // A language the catalogue lacks the sentences in reads them in English, marked as English.
  for (const l of codes.filter((c) => !(c in words.academyTitle)))
    assert.deepEqual(unknownHostText(l).lang, "en", l);
  assert.equal(unknownHostText("ru").title, words.academyTitle.ru);
});

test("isAcademyLocale: a shipped language is one, an unknown one falls back to English", () => {
  assert.equal(isAcademyLocale("en"), true);
  assert.equal(isAcademyLocale("ru"), true);
  for (const odd of ["xx", "", "toString", "__proto__", "constructor"]) {
    assert.equal(isAcademyLocale(odd), false, odd);
    assert.equal(unknownHostText(odd).lang, "en", odd);
    assert.equal(unknownHostText(odd).title, words.academyTitle.en, odd);
  }
});

test("the Worker answers an unknown host with its own page, a known host's miss with the view", () => {
  const src = read("custom-worker.mjs");
  assert.match(src, /import \{ unknownHostResponse \} from "\.\/lib\/unknown-host\.ts";/);
  assert.match(
    src,
    /drawn\?\.status === 404\s*\?\s*unknownHostResponse\(request, env\.ACADEMORIX_APP_ENV\)\s*:\s*asNotFound\(res, drawn\)/,
  );
});

test("the classic stylesheet paints drawings with the set's own colours", () => {
  const css = read("styles", "site.css");
  const light = css.slice(css.indexOf("--illustration-panel"));
  for (const [tone, value] of Object.entries(art.tokens.light))
    assert.ok(light.includes(`--illustration-${tone}: ${value};`), `light ${tone}`);
  const dark = css.slice(
    css.indexOf("@media (prefers-color-scheme: dark) {\n  :root {\n    --illustration"),
  );
  for (const [tone, value] of Object.entries(art.tokens.dark))
    assert.ok(dark.includes(`--illustration-${tone}: ${value};`), `dark ${tone}`);
});
