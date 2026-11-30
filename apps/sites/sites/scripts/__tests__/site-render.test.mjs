/**
 * ADR-0021 guards for the academy website renderer: content is text, never HTML; the academy
 * comes from the Host header via /sites/resolve only; unprefixed URLs reach the default-language
 * segment; the frame speaks en / ar / ru.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { W } from "../fixtures/words.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const walk = (dir) =>
  readdirSync(join(SITES, dir)).flatMap((f) => {
    const rel = join(dir, f);
    return statSync(join(SITES, rel)).isDirectory() ? walk(rel) : [rel];
  });
const sources = ["src"].flatMap(walk).filter((f) => /\.tsx?$/.test(f));

test("no source renders raw HTML", () => {
  for (const f of sources) assert.equal(/dangerouslySetInnerHTML/.test(read(f)), false, f);
});

test("the site is looked up by Host only, through the public resolve endpoint", () => {
  const lib = read("src", "functions", "site.function.ts");
  assert.match(lib, /\/sites\/resolve\?host=\$\{encodeURIComponent\(host\)\}/);
  assert.match(lib, /\.get\("host"\)/);
  assert.equal(
    /x-forwarded-host|tenant/i.test(lib.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")),
    false,
  );
  // A 404 is thrown out of the cached lookup (never stored) and becomes the 404 page.
  assert.match(lib, /res\.status === 404\) throw new NoSite\(\)/);
  assert.match(lib, /if \(e instanceof NoSite\) return null/);
  // The per-IP rate limit on /sites/resolve needs the visitor's edge-set address, not the Worker's.
  assert.match(lib, /get\("cf-connecting-ip"\)/);
  assert.match(lib, /"X-Forwarded-For": ip/);
  // ...and the API honours it only with the Worker's proof (a binding, never a file value).
  assert.match(lib, /process\.env\.EDGE_WORKER_SHARED_SECRET/);
  assert.match(lib, /"X-Academorix-Edge-Proof": proof/);
});

test("every allow-listed section kind has a renderer", () => {
  const sections = read("src", "components", "sections", "sections.tsx");
  for (const kind of ["hero", "text", "features", "cta", "contact", "events"])
    assert.match(sections, new RegExp(`case "${kind}":`));
});

test("external links open safely; logos and OG images are https only", () => {
  assert.match(read("src", "components", "sections", "sections.tsx"), /rel="noopener noreferrer"/);
  const page = read("src", "src", "app", "[locale]", "[[...path]]", "page.tsx");
  assert.match(page, /httpsUrl\(found\.academy\.logoUrl\)/);
  assert.match(page, /httpsUrl\(seo\.ogImage\)/);
});

test("unprefixed paths rewrite to the default-language segment", () => {
  const config = read("next.config.mjs");
  assert.match(config, /\{ source: "\/", destination: "\/_" \}/);
  assert.match(config, /destination: "\/_\/:path"/);
});

test("noindex sites close robots and empty the sitemap", () => {
  // The rules live in src/functions/seo.function.ts (behaviour: scripts/__tests__/site-seo.test.mjs); the routes only call them.
  const seo = read("src", "functions", "seo.function.ts");
  assert.match(seo, /!o\.primaryHost \|\| o\.noIndex \|\| !o\.indexable\)/);
  assert.match(seo, /!o\.indexable \|\| o\.site\.seo\.noIndex\) return \[\]/);
  assert.match(
    read("src", "src", "app", "robots.ts"),
    /robotsFile\(\{[\s\S]*noIndex: !!found\?\.site\.seo\.noIndex/,
  );
  assert.match(read("src", "src", "app", "sitemap.ts"), /sitemapEntries\(/);
});

test("frame labels exist for every locale with the same keys, served by the word catalogue", () => {
  const keys = (l) => Object.keys(W[l].labels).sort();
  for (const l of ["ar", "ru"]) assert.deepEqual(keys(l), keys("en"), l);
  // No word of them is written in the app any more.
  assert.equal(existsSync(join(SITES, "src", "functions", "labels.function.ts")), false);
  assert.equal(existsSync(join(SITES, "src", "functions", "v2-labels.ts")), false);
  assert.equal(existsSync(join(SITES, "src", "functions", "strings")), false);
});

test("addresses and places use the locale-aware join, never a hard-coded comma", () => {
  const sections = read("src", "components", "sections", "sections.tsx");
  assert.equal(/\.join\(", "\)/.test(sections), false);
  assert.equal(sections.match(/joinParts\(/g).length, 2);
});

test("an unknown path on a known site gets a translated not-found page that is still a 404", () => {
  const page = read("src", "src", "app", "[locale]", "[[...path]]", "page.tsx");
  // The page still answers through notFound() (a real 404), and its metadata is noindex. A revamped
  // site first offers its generated pages (sites revamp: trial, register, branch, programme), with
  // the address's query for their filters. A page the site still explains (a programme taken off
  // the website) still answers through notFound(); the Worker's fill draws its body.
  assert.match(
    page,
    /if \(!r\) \{\s+const g = await generated\(params(?:, searchParams)?\);\s+const body = g \? await generatedPage\(g\) : null;\s+if \(body\) return body;[\s\S]{0,400}?notFound\(\);/,
  );
  assert.match(page, /return meta \?\? gone\?\.metadata \?\? notFoundMetadata\(params\);/);
  assert.match(page, /if \(!found\?\.v2\) return null;/);
  assert.match(page, /const robots = \{ index: false, follow: false \};/);
  // One view, used by Next's boundary and by the page the Worker asks for.
  assert.match(
    read("src", "src", "app", "[locale]", "not-found.tsx"),
    /<NotFoundView found=\{found\}/,
  );
  assert.match(
    page,
    /if \(view\) return <NotFoundView found=\{view\.found\} locale=\{view\.locale\} \/>;/,
  );
  assert.match(page, /pathFrom\(path\) !== NOT_FOUND_VIEW_PATH/);
  const nf = read("src", "components", "not-found", "not-found.tsx");
  for (const key of ["notFoundTitle", "notFoundBody", "notFoundHome"]) {
    assert.match(nf, new RegExp(`labels\\.${key}`));
    for (const l of ["en", "ar", "ru"]) assert.ok(W[l].labels[key], `${l}.${key}`);
  }
  assert.match(nf, /found\.academy\.name/);
  assert.match(nf, /localizeHref\("\/", locale, fallback\)/);
  // Works under the CSP: a server component with no script, no client hook, no inline handler.
  assert.equal(/"use client"|useState|useEffect|onClick|<script/.test(nf), false);
  // The visited language reaches it from the layout.
  assert.match(
    read("src", "src", "app", "[locale]", "layout.tsx"),
    /requestState\(\)\.locale = locale;/,
  );
});

test("Arabic pages use the self-hosted brand face; nothing is fetched from another origin", () => {
  const fonts = read("src", "styles", "fonts.css");
  assert.match(fonts, /@import "@fontsource\/tajawal\/arabic-400\.css";/);
  assert.match(fonts, /@import "@fontsource\/tajawal\/arabic-700\.css";/);
  assert.equal(/https?:\/\//.test(fonts), false);
  const css = read("src", "styles", "site.css");
  assert.match(css, /html:lang\(ar\) body \{\s*font-family:\s*"Tajawal",/);
  assert.match(css, /html:lang\(ar\) body \{[^}]*font-size: 1\.0625rem;[^}]*line-height: 1\.8;/);
  assert.equal(/url\(\s*["']?https?:|@import\s+url/.test(css), false);
  assert.match(
    read("src", "src", "app", "[locale]", "layout.tsx"),
    /import "@\/src\/styles\/fonts\.css";/,
  );
  const pkg = JSON.parse(read("package.json"));
  assert.ok(pkg.dependencies["@fontsource/tajawal"]);
});

test("event cards line their booking button up at the bottom", () => {
  const css = read("src", "styles", "site.css");
  assert.match(css, /\.event \{[^}]*display: flex;[^}]*flex-direction: column;/);
  assert.match(css, /\.event \.button \{[^}]*margin-block-start: auto;/);
});

test("the Arabic trial label is a trial session, not an audition", () => {
  assert.equal(W.ar.labels.eventTrial, "حصة تجريبية");
  assert.notEqual(W.ar.labels.eventTrial, "تجربة أداء");
});
