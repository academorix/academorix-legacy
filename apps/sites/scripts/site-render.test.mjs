/**
 * ADR-0021 guards for the academy website renderer: content is text, never HTML; the academy
 * comes from the Host header via /sites/resolve only; unprefixed URLs reach the default-language
 * segment; the frame speaks en / ar / ru.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const walk = (dir) =>
  readdirSync(join(SITES, dir)).flatMap((f) => {
    const rel = join(dir, f);
    return statSync(join(SITES, rel)).isDirectory() ? walk(rel) : [rel];
  });
const sources = ["app", "components", "lib"].flatMap(walk).filter((f) => /\.tsx?$/.test(f));

test("no source renders raw HTML", () => {
  for (const f of sources) assert.equal(/dangerouslySetInnerHTML/.test(read(f)), false, f);
});

test("the site is looked up by Host only, through the public resolve endpoint", () => {
  const lib = read("lib", "site.ts");
  assert.match(lib, /\/sites\/resolve\?host=\$\{encodeURIComponent\(host\)\}/);
  assert.match(lib, /\.get\("host"\)/);
  assert.equal(
    /x-forwarded-host|tenant/i.test(lib.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")),
    false,
  );
  assert.match(lib, /res\.status === 404\) return null/);
  // The per-IP rate limit on /sites/resolve needs the visitor's edge-set address, not the Worker's.
  assert.match(lib, /get\("cf-connecting-ip"\)/);
  assert.match(lib, /"X-Forwarded-For": ip/);
});

test("every allow-listed section kind has a renderer", () => {
  const sections = read("components", "sections.tsx");
  for (const kind of ["hero", "text", "features", "cta", "contact", "events"])
    assert.match(sections, new RegExp(`case "${kind}":`));
});

test("external links open safely; logos and OG images are https only", () => {
  assert.match(read("components", "sections.tsx"), /rel="noopener noreferrer"/);
  const page = read("app", "[locale]", "[[...path]]", "page.tsx");
  assert.match(page, /httpsUrl\(found\.academy\.logoUrl\)/);
  assert.match(page, /httpsUrl\(seo\.ogImage\)/);
});

test("unprefixed paths rewrite to the default-language segment", () => {
  const config = read("next.config.mjs");
  assert.match(config, /\{ source: "\/", destination: "\/_" \}/);
  assert.match(config, /destination: "\/_\/:path"/);
});

test("noindex sites close robots and empty the sitemap", () => {
  // The rules live in lib/seo.ts (behaviour: scripts/site-seo.test.mjs); the routes only call them.
  const seo = read("lib", "seo.ts");
  assert.match(seo, /!o\.primaryHost \|\| o\.noIndex \|\| !o\.indexable\)/);
  assert.match(seo, /!o\.indexable \|\| o\.site\.seo\.noIndex\) return \[\]/);
  assert.match(
    read("app", "robots.ts"),
    /robotsFile\(\{[\s\S]*noIndex: !!found\?\.site\.seo\.noIndex/,
  );
  assert.match(read("app", "sitemap.ts"), /sitemapEntries\(/);
});

test("frame labels exist for every locale with the same keys", () => {
  const labels = read("lib", "labels.ts");
  const block = (l) =>
    labels.slice(
      labels.indexOf(`\n  ${l}: {`),
      labels.indexOf("\n  },", labels.indexOf(`\n  ${l}: {`)),
    );
  const keys = (l) => [...block(l).matchAll(/\n    (\w+):/g)].map((m) => m[1]).sort();
  for (const l of ["ar", "ru"]) assert.deepEqual(keys(l), keys("en"), l);
});
