/**
 * Full-page states carry a brand illustration (apps/academorix/docs/src/internal/standards/ui.md, owner 28 Nov 2026): the Worker's
 * own pages (outage, no published site) draw the brand set's markup from src/content/outage/art.json, decorative,
 * mirrored in right-to-left pages, in the set's light and dark colours; a host with no published site
 * gets the neutral Academorix 404 (src/functions/no-site.function.ts, ACA-2261) with the academy drawing instead of
 * Next's bare 404; the classic stylesheet carries the same colours as the set.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { noSiteResponse } from "../../src/functions/no-site.function.ts";
import { outageResponse } from "../../src/functions/outage.function.ts";
import { statePageHtml } from "../../src/functions/state-page.function.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(root, ...p), "utf8");
const art = JSON.parse(read("src", "content", "src", "content", "outage", "art.json"));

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
      assert.doesNotMatch(svg, /https?:/, `${name} ${dir} names no address inline`);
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

test("a host with no published site: the neutral 404 carries the academy drawing, mirrored in RTL", async () => {
  const res = noSiteResponse(new Request("https://nobody.academorix.site/ar/programmes"));
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.match(res.headers.get("X-Robots-Tag") ?? "", /noindex/);
  const html = await res.text();
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.ok(
    html.includes(`<span class="art" aria-hidden="true">${art.art.academy.rtl}</span><h1>`),
  );
  assert.ok(!html.includes(art.art.academy.ltr));
  assert.match(html, /\.art\{[^}]*pointer-events:none/);
  const en = await noSiteResponse(new Request("https://nobody.academorix.site/")).text();
  assert.ok(en.includes(`<span class="art" aria-hidden="true">${art.art.academy.ltr}</span><h1>`));
  assert.match(en, /<meta name="color-scheme" content="light dark">/);
  const head = noSiteResponse(new Request("https://x.example/", { method: "HEAD" }));
  assert.equal(await head.text(), "");
});

test("the Worker answers a host with no published site with the drawn page, a known host's miss with the view", () => {
  const src = read("src", "worker", "custom-worker.mjs");
  assert.match(src, /import \{ noSiteResponse \} from "\.\.\/functions\/no-site\.function\.ts";/);
  assert.match(
    src,
    /drawn\?\.status === 404\s*\?\s*noSiteResponse\(request\)\s*:\s*asNotFound\(res, drawn\)/,
  );
});

test("the classic stylesheet paints drawings with the set's own colours", () => {
  const css = read("src", "styles", "site.css");
  const light = css.slice(css.indexOf("--illustration-panel"));
  for (const [tone, value] of Object.entries(art.tokens.light))
    assert.ok(light.includes(`--illustration-${tone}: ${value};`), `light ${tone}`);
  const dark = css.slice(
    css.indexOf("@media (prefers-color-scheme: dark) {\n  :root {\n    --illustration"),
  );
  for (const [tone, value] of Object.entries(art.tokens.dark))
    assert.ok(dark.includes(`--illustration-${tone}: ${value};`), `dark ${tone}`);
});
